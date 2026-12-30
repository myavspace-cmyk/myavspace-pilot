-- AI-only complimentary allowances. These do not alter subscriptions or billing.
create table public.ai_test_allowances (
  user_id uuid primary key references public.test_accounts(user_id) on delete cascade,
  voice_minutes integer not null check (voice_minutes between 0 and 9999),
  text_messages integer not null check (text_messages between 0 and 9999),
  advanced boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.ai_test_allowances enable row level security;
revoke all on public.ai_test_allowances from public, anon, authenticated;

-- Grant only the six designated test workspaces, for 30 days from application.
do $$
begin
  if (select count(*) from public.test_accounts where ws_key in
    ('event_planner','freelancer','labor_department','labor_provider','production','staff')) <> 6
    or (select count(distinct ws_key) from public.test_accounts where ws_key in
    ('event_planner','freelancer','labor_department','labor_provider','production','staff')) <> 6
  then raise exception 'Expected six designated test accounts'; end if;
  insert into public.ai_test_allowances (user_id,voice_minutes,text_messages,advanced,expires_at)
    select user_id,60,200,true,now() + interval '30 days' from public.test_accounts
    where ws_key in ('event_planner','freelancer','labor_department','labor_provider','production','staff');
end $$;

create or replace function public.ai_usage_reserve(p_kind text, p_seconds integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  payer_id uuid;
  category text;
  sp public.sandbox_plans;
  pl public.plans;
  usage public.ai_usage_monthly;
  test_allowance public.ai_test_allowances;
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
  select * into test_allowance from public.ai_test_allowances
    where user_id = u and expires_at > now();
  if found then
    voice_limit := test_allowance.voice_minutes * 60;
    message_limit := test_allowance.text_messages;
    advanced := test_allowance.advanced;
  else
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

  end if;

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
