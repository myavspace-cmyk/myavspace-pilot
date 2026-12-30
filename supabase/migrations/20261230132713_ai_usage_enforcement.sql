-- Monthly per-person usage. Company members each receive the plan allowance.
-- Reservations are charged before provider calls, including failed calls.
create table public.ai_usage_monthly (
  payer uuid not null,
  user_id uuid not null,
  month_start date not null,
  voice_seconds integer not null default 0 check (voice_seconds >= 0),
  messages integer not null default 0 check (messages >= 0),
  updated_at timestamptz not null default now(),
  primary key (payer, user_id, month_start)
);
alter table public.ai_usage_monthly enable row level security;
revoke all on public.ai_usage_monthly from public, anon, authenticated;

-- The caller cannot choose a payer, plan, period or allowance. The first
-- organization follows choose_sandbox_plan's existing ordering.
create function public.ai_usage_reserve(p_kind text, p_seconds integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  payer_id uuid;
  category text;
  sp public.sandbox_plans;
  pl public.plans;
  usage public.ai_usage_monthly;
  period date := (now() at time zone 'UTC')::date - (extract(day from (now() at time zone 'UTC'))::int - 1);
  voice_limit integer;
  message_limit integer;
  advanced boolean;
  extra_seconds integer := 0;
  extra_messages integer := 0;
begin
  if u is null then raise exception 'Authentication required'; end if;
  if p_kind not in ('status','text','voice') or p_kind is null
     or p_seconds is null or (p_kind = 'voice' and p_seconds not between 1 and 15)
     or (p_kind <> 'voice' and p_seconds <> 0) then
    raise exception 'Invalid usage request';
  end if;

  select m.org_id, o.kind::text into payer_id, category
  from public.memberships m join public.orgs o on o.id = m.org_id
  where m.user_id = u order by m.org_id limit 1;
  if payer_id is null then payer_id := u; category := 'free'; end if;
  select * into sp from public.sandbox_plans where payer = payer_id;
  if found then
    if sp.status not in ('active','trial') or sp.status is null
       or (sp.status = 'trial' and (sp.trial_ends is null or sp.trial_ends < (now() at time zone 'UTC')::date))
       or (sp.expires_on is not null and sp.expires_on < (now() at time zone 'UTC')::date)
    then return jsonb_build_object('status','unavailable'); end if;
    select * into pl from public.plans where code = sp.plan and acct = category;
  elsif category in ('free','planner') then
    select * into pl from public.plans where code = case when category = 'free' then 'free_basic' else 'pl_basic' end and acct = category;
  else
    return jsonb_build_object('status','unavailable');
  end if;
  if pl.code is null or pl.status = 'draft'
     or jsonb_typeof(pl.limits->'ai_voice_minutes') is distinct from 'number'
     or jsonb_typeof(pl.limits->'ai_text_messages') is distinct from 'number'
     or jsonb_typeof(pl.limits->'ai_advanced') is distinct from 'number'
     or coalesce(pl.limits->>'ai_voice_minutes','') !~ '^[0-9]{1,4}$'
     or coalesce(pl.limits->>'ai_text_messages','') !~ '^[0-9]{1,4}$'
     or coalesce(pl.limits->>'ai_advanced','') not in ('0','1')
  then return jsonb_build_object('status','unavailable'); end if;
  voice_limit := (pl.limits->>'ai_voice_minutes')::integer * 60;
  message_limit := (pl.limits->>'ai_text_messages')::integer;
  advanced := pl.limits->>'ai_advanced' = '1';

  -- Serialize reservations for the same user, payer and month.
  insert into public.ai_usage_monthly (payer,user_id,month_start)
    values (payer_id,u,period) on conflict do nothing;
  select * into usage from public.ai_usage_monthly
    where payer = payer_id and user_id = u and month_start = period for update;
  if p_kind <> 'status' then
    if p_kind = 'voice' then extra_seconds := p_seconds; end if;
    extra_messages := 1;
    if usage.voice_seconds + extra_seconds > voice_limit or usage.messages + extra_messages > message_limit then
      return jsonb_build_object('status','limit','voice_seconds',usage.voice_seconds,'voice_limit',voice_limit,
        'messages',usage.messages,'message_limit',message_limit,'resets_on',(period + interval '1 month')::date,'advanced',advanced);
    end if;
    update public.ai_usage_monthly set voice_seconds = voice_seconds + extra_seconds,
      messages = messages + extra_messages, updated_at = now()
      where payer = payer_id and user_id = u and month_start = period returning * into usage;
  end if;
  return jsonb_build_object('status','ok','voice_seconds',usage.voice_seconds,'voice_limit',voice_limit,
    'messages',usage.messages,'message_limit',message_limit,'resets_on',(period + interval '1 month')::date,'advanced',advanced);
end $$;
revoke all on function public.ai_usage_reserve(text,integer) from public, anon;
grant execute on function public.ai_usage_reserve(text,integer) to authenticated;

-- Aggregate only. Billing administrators cannot read individual conversations
-- or usage rows through this function.
create function public.ai_usage_admin_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  period date := (now() at time zone 'UTC')::date - (extract(day from (now() at time zone 'UTC'))::int - 1);
  result jsonb;
begin
  perform public.admin_require('billing');
  select jsonb_build_object('month_start', period, 'member_accounts', count(*),
    'voice_seconds', coalesce(sum(voice_seconds),0), 'messages', coalesce(sum(messages),0))
    into result from public.ai_usage_monthly
    where month_start = period and (voice_seconds > 0 or messages > 0);
  return result;
end $$;
revoke all on function public.ai_usage_admin_summary() from public, anon;
grant execute on function public.ai_usage_admin_summary() to authenticated;
