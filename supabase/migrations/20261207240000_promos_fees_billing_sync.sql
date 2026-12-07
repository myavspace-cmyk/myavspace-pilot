-- Phase 4 (Geovani, Dec 7): promo codes, platform fee rules and a payment-provider sync queue.
-- Nothing charges: the payment provider isn't connected. Fee rules only calculate; the sync queue only records what a
-- provider would need to be told, once, with a unique key, so nothing can be sent twice later. Nothing is ever marked paid.
-- Rollback: supabase/rollback/20261207240000_promos_fees_billing_sync_rollback.sql

create table public.rollback_platform_p4 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p4 enable row level security;
revoke all on public.rollback_platform_p4 from anon, authenticated;
insert into public.rollback_platform_p4 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('membership_apply');

-- 1. Promo codes.
create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  description text,
  kind text not null check (kind in ('percent','amount')),
  value numeric(10,2) not null check (value > 0),
  duration_months int check (duration_months between 1 and 120),   -- null = for as long as they stay on the plan
  trial_days int not null default 0 check (trial_days between 0 and 365),
  plan_codes text[] not null default '{}', categories text[] not null default '{}',   -- empty = any
  starts_on date, ends_on date, max_redemptions int check (max_redemptions > 0),
  new_customers_only boolean not null default false,
  status text not null default 'active' check (status in ('active','paused','archived')),
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100));
create table public.promo_redemptions (
  id uuid primary key default gen_random_uuid(), promo_id uuid not null references public.promo_codes(id), payer uuid not null,
  at timestamptz not null default now(), by uuid, batch_id uuid, discount_until date, unique (promo_id, payer));
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_codes, public.promo_redemptions from anon, authenticated;

-- Applies a code to one payer's current plan (used by members, single admin changes and bulk changes).
create or replace function public.promo_apply(p_payer uuid, p_code text, p_actor uuid, p_batch uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare pc public.promo_codes; sp public.sandbox_plans; cat text; today date := public.pilot_today(); n int; until date;
begin
  select * into pc from public.promo_codes where code = upper(trim(coalesce(p_code, '')));
  if not found or pc.status <> 'active' or (pc.starts_on is not null and pc.starts_on > today) or (pc.ends_on is not null and pc.ends_on < today) then
    raise exception 'That promo code isn''t valid'; end if;
  select * into sp from public.sandbox_plans where payer = p_payer for update;
  if not found or sp.status in ('canceled','expired') then raise exception 'Choose a plan first, then add the promo code'; end if;
  if cardinality(pc.plan_codes) > 0 and not sp.plan = any(pc.plan_codes) then raise exception 'That promo code doesn''t apply to this plan'; end if;
  select category into cat from public.payer_info(p_payer);
  if cardinality(pc.categories) > 0 and not cat = any(pc.categories) then raise exception 'That promo code doesn''t apply to this account type'; end if;
  if exists (select 1 from public.promo_redemptions where promo_id = pc.id and payer = p_payer) then raise exception 'This account already used that promo code'; end if;
  if pc.new_customers_only and exists (select 1 from public.membership_history h where h.payer = p_payer and h.at < now() - interval '1 day') then
    raise exception 'That promo code is for new members only'; end if;
  select count(*) into n from public.promo_redemptions where promo_id = pc.id;
  if pc.max_redemptions is not null and n >= pc.max_redemptions then raise exception 'That promo code has been fully used'; end if;
  until := case when pc.duration_months is not null then (today + make_interval(months => pc.duration_months))::date end;
  update public.sandbox_plans set discount_pct = case when pc.kind = 'percent' then pc.value end, discount_amount = case when pc.kind = 'amount' then pc.value end,
    discount_until = until,
    status = case when pc.trial_days > 0 and status in ('active','trial') then 'trial' else status end,
    trial_ends = case when pc.trial_days > 0 and status in ('active','trial') then greatest(coalesce(trial_ends, today), today) + pc.trial_days else trial_ends end,
    changed_by = p_actor, updated_at = now()
  where payer = p_payer;
  insert into public.promo_redemptions (promo_id, payer, by, batch_id, discount_until) values (pc.id, p_payer, p_actor, p_batch, until);
  return pc.code;
end $$;

-- Membership changes gain "apply promo code".
do $$ declare d text; begin
  d := pg_get_functiondef('public.membership_apply(uuid,text,jsonb,text,uuid,uuid,boolean)'::regprocedure);
  if position('    elsif p_action = ''lock_price'' then' in d) = 0 then raise exception 'membership_apply changed; review'; end if;
  d := replace(d, '    elsif p_action = ''lock_price'' then',
    '    elsif p_action = ''apply_promo'' then
      perform public.promo_apply(p_payer, p_params ->> ''code'', p_actor, p_batch);
      msg := ''Promo code '' || upper(p_params ->> ''code'') || '' was applied to your membership.'';
    elsif p_action = ''lock_price'' then');
  execute d;
end $$;

-- Members (or a company admin) redeem a code on their own plan.
create or replace function public.redeem_promo(p_code text) returns text language plpgsql security definer set search_path = '' as $$
declare m record; v_payer uuid; c text; err text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select x.org_id, x.role into m from public.memberships x where x.user_id = auth.uid() order by x.org_id limit 1;
  if m.org_id is not null and m.role <> 'admin' then raise exception 'Only a company admin can add a promo code'; end if;
  v_payer := coalesce(m.org_id, auth.uid());
  -- Slow down guessing: at most 10 failed tries per account per hour (failed tries are kept even though the attempt is undone).
  if (select count(*) from public.membership_history where payer = v_payer and action = 'member.promo_failed' and at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries. Try again in an hour.'; end if;
  begin
    c := public.promo_apply(v_payer, p_code, auth.uid(), null);
  exception when others then err := sqlerrm;
  end;
  if err is not null then
    insert into public.membership_history (payer, by, action, after) values (v_payer, auth.uid(), 'member.promo_failed', jsonb_build_object('code', upper(left(coalesce(p_code, ''), 32))));
    return 'error: ' || err;
  end if;
  insert into public.membership_history (payer, by, action, after) values (v_payer, auth.uid(), 'member.promo', jsonb_build_object('code', c));
  return c;
end $$;

create or replace function public.admin_promos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('used', (select count(*) from public.promo_redemptions r where r.promo_id = p.id),
      'recent', (select jsonb_agg(jsonb_build_object('name', (select name from public.payer_info(r.payer)), 'at', r.at)) from
        (select * from public.promo_redemptions r where r.promo_id = p.id order by at desc limit 5) r))
    order by p.status, p.created_at desc) from public.promo_codes p), '[]');
end $$;

create or replace function public.admin_promo_save(p_id uuid, p_code text, p_description text, p_kind text, p_value numeric, p_duration_months int, p_trial_days int,
  p_plan_codes text[], p_categories text[], p_starts_on date, p_ends_on date, p_max int, p_new_only boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; c text := upper(trim(coalesce(p_code, '')));
begin
  perform public.admin_require_fresh('billing');
  if c !~ '^[A-Z0-9_-]{3,32}$' then raise exception 'Codes are 3 to 32 letters, numbers, - or _'; end if;
  if p_kind not in ('percent','amount') then raise exception 'Choose percent or amount off'; end if;
  if p_ends_on is not null and p_starts_on is not null and p_ends_on < p_starts_on then raise exception 'The end date is before the start date'; end if;
  if v is null then
    insert into public.promo_codes (code, description, kind, value, duration_months, trial_days, plan_codes, categories, starts_on, ends_on, max_redemptions, new_customers_only, created_by)
    values (c, nullif(trim(coalesce(p_description, '')), ''), p_kind, p_value, p_duration_months, coalesce(p_trial_days, 0), coalesce(p_plan_codes, '{}'), coalesce(p_categories, '{}'),
      p_starts_on, p_ends_on, p_max, coalesce(p_new_only, false), auth.uid()) returning id into v;
  else
    -- Once used, the discount itself is fixed (people redeemed it on those terms); dates, limits and wording can change.
    if exists (select 1 from public.promo_redemptions where promo_id = v) and exists (select 1 from public.promo_codes where id = v
        and (code <> c or kind <> p_kind or value <> p_value or duration_months is distinct from p_duration_months or trial_days <> coalesce(p_trial_days, 0))) then
      raise exception 'This code has been used, so its discount can''t change. Pause it and create a new code instead.';
    end if;
    update public.promo_codes set code = c, description = nullif(trim(coalesce(p_description, '')), ''), kind = p_kind, value = p_value, duration_months = p_duration_months,
      trial_days = coalesce(p_trial_days, 0), plan_codes = coalesce(p_plan_codes, '{}'), categories = coalesce(p_categories, '{}'), starts_on = p_starts_on, ends_on = p_ends_on,
      max_redemptions = p_max, new_customers_only = coalesce(p_new_only, false), updated_at = now() where id = v;
    if not found then raise exception 'Promo code not found'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_promo_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('billing');
  if p_status not in ('active','paused','archived') then raise exception 'Unknown status'; end if;
  update public.promo_codes set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Promo code not found'; end if;
end $$;

-- 2. Platform fee rules (calculation only until payments are connected).
create table public.fee_rules (
  id uuid primary key default gen_random_uuid(),
  service text not null check (service in ('completed_payment','gig_booking','labor_booking','marketplace_sale','rental','evaluation','class')),
  category text check (category in ('freelancer','production','labor','planner','internal')),   -- null = every account type
  kind text not null check (kind in ('percent','fixed','hourly')),
  value numeric(10,2) not null check (value >= 0),
  min_fee numeric(10,2), max_fee numeric(10,2),
  starts_on date, ends_on date, active boolean not null default true, note text,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.fee_rules enable row level security;
revoke all on public.fee_rules from anon, authenticated;

-- The fee for one charge: a fee waiver wins; then the account's plan (usage % for completed payments, booking fee for bookings);
-- then the most specific active rule (account type before "everyone").
create or replace function public.platform_fee(p_payer uuid, p_service text, p_amount numeric, p_hours numeric) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare sp public.sandbox_plans; pl public.plans; cat text; r public.fee_rules; fee numeric; src text; today date := public.pilot_today();
begin
  select * into sp from public.sandbox_plans where payer = p_payer;
  select category into cat from public.payer_info(p_payer);
  if sp.fee_waiver_until is not null and sp.fee_waiver_until >= today then
    return jsonb_build_object('fee', 0, 'source', 'Fees waived until ' || sp.fee_waiver_until, 'category', cat, 'net', coalesce(p_amount, 0));
  end if;
  select * into pl from public.plans where code = sp.plan;
  if p_service = 'completed_payment' and coalesce(sp.locked_pct, pl.pct, 0) > 0 and sp.status in ('active','trial') then
    fee := round(coalesce(p_amount, 0) * coalesce(sp.locked_pct, pl.pct) / 100, 2); src := pl.name || ' plan: ' || coalesce(sp.locked_pct, pl.pct) || '%';
  elsif p_service in ('gig_booking','labor_booking') and coalesce(pl.booking_fee ->> 'type', '') <> '' and sp.status in ('active','trial') then
    fee := case pl.booking_fee ->> 'type' when 'percent' then round(coalesce(p_amount, 0) * (pl.booking_fee ->> 'value')::numeric / 100, 2)
      when 'hourly' then round(coalesce(p_hours, 0) * (pl.booking_fee ->> 'value')::numeric, 2) else (pl.booking_fee ->> 'value')::numeric end;
    src := pl.name || ' plan booking fee';
  else
    select * into r from public.fee_rules f where f.service = p_service and f.active and (f.category = cat or f.category is null)
      and (f.starts_on is null or f.starts_on <= today) and (f.ends_on is null or f.ends_on >= today)
    order by (f.category is null), f.created_at desc limit 1;
    if not found then return jsonb_build_object('fee', 0, 'source', 'No fee rule for this service', 'category', cat, 'net', coalesce(p_amount, 0)); end if;
    fee := case r.kind when 'percent' then round(coalesce(p_amount, 0) * r.value / 100, 2) when 'hourly' then round(coalesce(p_hours, 0) * r.value, 2) else r.value end;
    fee := greatest(coalesce(r.min_fee, fee), least(coalesce(r.max_fee, fee), fee));
    src := 'Rule: ' || r.kind || ' ' || r.value || coalesce(' for ' || r.category, ' for everyone');
  end if;
  return jsonb_build_object('fee', fee, 'source', src, 'category', cat, 'net', round(coalesce(p_amount, 0) - fee, 2));
end $$;

create or replace function public.admin_fee_rules() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return coalesce((select jsonb_agg(to_jsonb(f) order by f.service, f.category nulls last) from public.fee_rules f), '[]');
end $$;

create or replace function public.admin_fee_rule_save(p_id uuid, p_service text, p_category text, p_kind text, p_value numeric, p_min numeric, p_max numeric,
  p_starts_on date, p_ends_on date, p_active boolean, p_note text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require_fresh('billing');
  if p_kind = 'percent' and p_value > 50 then raise exception 'A percentage fee can''t be over 50%%'; end if;
  if p_min is not null and p_max is not null and p_min > p_max then raise exception 'Minimum is above maximum'; end if;
  if v is null then
    insert into public.fee_rules (service, category, kind, value, min_fee, max_fee, starts_on, ends_on, active, note, created_by)
    values (p_service, nullif(p_category, ''), p_kind, p_value, p_min, p_max, p_starts_on, p_ends_on, coalesce(p_active, true), nullif(trim(coalesce(p_note, '')), ''), auth.uid()) returning id into v;
  else
    update public.fee_rules set service = p_service, category = nullif(p_category, ''), kind = p_kind, value = p_value, min_fee = p_min, max_fee = p_max,
      starts_on = p_starts_on, ends_on = p_ends_on, active = coalesce(p_active, active), note = nullif(trim(coalesce(p_note, '')), ''), updated_at = now() where id = v;
    if not found then raise exception 'Rule not found'; end if;
  end if;
  return v;
end $$;

create or replace function public.admin_fee_preview(p_payer uuid, p_service text, p_amount numeric, p_hours numeric) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return public.platform_fee(p_payer, p_service, p_amount, p_hours);
end $$;

-- 3. Payment-provider sync queue. Every membership change is recorded once (unique key) for the provider to apply later.
-- Status stays "held" while no provider is connected. Nothing here marks anything paid.
create table public.billing_outbox (
  id bigserial primary key, payer uuid not null, event text not null, payload jsonb not null,
  idempotency_key text not null unique, status text not null default 'held' check (status in ('held','sent','failed','skipped')),
  created_at timestamptz not null default now(), sent_at timestamptz, error text);
alter table public.billing_outbox enable row level security;
revoke all on public.billing_outbox from anon, authenticated;
revoke all on sequence public.billing_outbox_id_seq from anon, authenticated;

insert into public.pilot_settings (key, value) values ('payment_provider', 'none') on conflict (key) do nothing;

create or replace function public.billing_outbox_record() returns trigger language plpgsql security definer set search_path = '' as $$
declare pl jsonb;
begin
  pl := jsonb_build_object('plan', new.plan, 'status', new.status, 'interval', new.billing_interval, 'price', new.locked_price, 'pct', new.locked_pct,
    'trial_ends', new.trial_ends, 'renews_on', new.renews_on, 'auto_renew', new.auto_renew, 'comp_until', new.comp_until,
    'discount_pct', new.discount_pct, 'discount_amount', new.discount_amount, 'discount_until', new.discount_until, 'fee_waiver_until', new.fee_waiver_until);
  if tg_op = 'UPDATE' and pl = jsonb_build_object('plan', old.plan, 'status', old.status, 'interval', old.billing_interval, 'price', old.locked_price, 'pct', old.locked_pct,
    'trial_ends', old.trial_ends, 'renews_on', old.renews_on, 'auto_renew', old.auto_renew, 'comp_until', old.comp_until,
    'discount_pct', old.discount_pct, 'discount_amount', old.discount_amount, 'discount_until', old.discount_until, 'fee_waiver_until', old.fee_waiver_until) then
    return new;
  end if;
  insert into public.billing_outbox (payer, event, payload, idempotency_key)
  values (new.payer, case when tg_op = 'INSERT' then 'subscription.created' else 'subscription.updated' end, pl,
    'sub:' || new.payer || ':' || md5(pl::text || txid_current()::text))
  on conflict (idempotency_key) do nothing;
  return new;
end $$;
create trigger billing_outbox_record after insert or update on public.sandbox_plans for each row execute function public.billing_outbox_record();

create or replace function public.admin_billing_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return jsonb_build_object(
    'provider', coalesce((select value from public.pilot_settings where key = 'payment_provider'), 'none'),
    'held', (select count(*) from public.billing_outbox where status = 'held'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', o.created_at, 'event', o.event, 'name', (select name from public.payer_info(o.payer)), 'status', o.status,
        'plan', o.payload ->> 'plan', 'price', o.payload ->> 'price', 'sub_status', o.payload ->> 'status') order by o.created_at desc)
      from (select * from public.billing_outbox order by created_at desc limit 25) o), '[]'),
    'promo_redemptions', (select count(*) from public.promo_redemptions),
    'payers', coalesce((select jsonb_agg(jsonb_build_object('payer', x.id, 'name', x.name) order by x.name) from (
      select o.id, o.name from public.orgs o union all
      select p.id, p.full_name from public.profiles p where not exists (select 1 from public.memberships m where m.user_id = p.id)) x), '[]'));
end $$;

-- 4. Audit and grants.
do $$ declare t text; begin
  foreach t in array array['promo_codes','fee_rules'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;
revoke execute on function public.promo_apply(uuid,text,uuid,uuid), public.platform_fee(uuid,text,numeric,numeric), public.billing_outbox_record() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['redeem_promo(text)','admin_promos()','admin_promo_save(uuid,text,text,text,numeric,integer,integer,text[],text[],date,date,integer,boolean)',
    'admin_promo_status(uuid,text)','admin_fee_rules()','admin_fee_rule_save(uuid,text,text,text,numeric,numeric,numeric,date,date,boolean,text)',
    'admin_fee_preview(uuid,text,numeric,numeric)','admin_billing_status()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
