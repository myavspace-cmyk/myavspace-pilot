-- Platform Management Center, phases 2-3 (Geovani, Dec 7).
-- Phase 2: more admin permissions, admin overview, approval rules per account category, company verification,
--          account activity, export logging, bulk account actions.
-- Phase 3: editable plan catalog (replaces the hardcoded plan list), legacy price locks, scheduled price changes,
--          individual membership tools, membership history, bulk membership changes with preview, confirmation,
--          second-admin approval over 25 accounts (or all members), run-once guard and completion report.
-- Billing stays off: every money change is a record only. Nothing is ever marked paid.
-- Rollback: supabase/rollback/20261207220000_platform_accounts_memberships_rollback.sql

-- 0. Save functions this migration changes.
create table public.rollback_platform_p3 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p3 enable row level security;
revoke all on public.rollback_platform_p3 from anon, authenticated;
insert into public.rollback_platform_p3 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('plan_catalog','choose_sandbox_plan','account_controls_for_new_profile','admin_set_auto_approve',
  'my_admin','admin_invite','admin_set_member','admin_security_center','admin_role_perms');

-- 1. More admin permissions.
create or replace function public.admin_all_perms() returns text[] language sql immutable set search_path = '' as $$
  select array['accounts','billing','content','support','advertising','communications','moderation','analytics','settings'] $$;
alter table public.admin_members drop constraint admin_members_permissions_check;
alter table public.admin_members add constraint admin_members_permissions_check
  check (permissions <@ array['accounts','billing','content','support','advertising','communications','moderation','analytics','settings']::text[]);
do $$ declare r record; d text; d0 text; begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('my_admin','admin_invite','admin_set_member','admin_security_center','admin_role_perms') loop
    d0 := pg_get_functiondef(r.oid);
    d := replace(d0, 'array[''accounts'',''billing'',''content'',''support'']', 'public.admin_all_perms()');
    d := replace(d, 'where p in (''accounts'',''billing'',''content'',''support'')', 'where p = any(public.admin_all_perms())');
    d := replace(d, 'when ''support_admin'' then array[''support'']', 'when ''support_admin'' then array[''support'',''moderation'']');
    if d <> d0 then execute d; end if;
  end loop;
end $$;
update public.admin_members set permissions = public.admin_all_perms() where role = 'super_admin';
update public.admin_members set permissions = array(select distinct unnest(permissions || array['moderation'])) where role = 'support_admin';

-- 2. Account category (same rule as the Sign-ups page) and payers.
create or replace function public.account_category(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.admin_members a where a.user_id = p_user and a.status = 'active')
                or coalesce((select c.internal_staff from public.account_controls c where c.user_id = p_user), false) then 'internal'
    else coalesce((select o.kind::text from public.memberships x join public.orgs o on o.id = x.org_id where x.user_id = p_user
      order by case o.kind::text when 'production' then 1 when 'labor' then 2 when 'planner' then 3 else 4 end limit 1), 'freelancer') end $$;
revoke execute on function public.account_category(uuid) from public, anon, authenticated;

-- 3. Approval rules per category (replaces the single auto-approve switch).
insert into public.pilot_settings (key, value)
select 'approval_' || c, case when coalesce((select value from public.pilot_settings where key = 'auto_approve'), 'true') = 'false' then 'manual' else 'auto' end
from unnest(array['freelancer','production','labor','planner','internal']) c
on conflict (key) do nothing;

create or replace function public.account_controls_for_new_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.account_controls (user_id, approval)
  values (new.id, case when coalesce((select value from public.pilot_settings where key = 'approval_freelancer'), 'auto') = 'manual'
                        and not exists (select 1 from public.pilot_admins where user_id = new.id) then 'pending' else 'approved' end)
  on conflict do nothing;
  return new;
end $$;

-- When a brand-new account joins a company, the company type's rule decides (only while nobody has reviewed it yet).
create or replace function public.account_approval_on_membership() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text; rule text;
begin
  select o.kind::text into k from public.orgs o where o.id = new.org_id;
  rule := coalesce((select value from public.pilot_settings where key = 'approval_' || k), 'auto');
  update public.account_controls c set approval = case when rule = 'manual' and not exists (select 1 from public.pilot_admins a where a.user_id = new.user_id) then 'pending' else 'approved' end,
    updated_at = now()
  where c.user_id = new.user_id and c.approval_by is null and c.approval in ('approved','pending') and c.created_at > now() - interval '1 day';
  return new;
end $$;
create trigger account_approval_on_membership after insert on public.memberships for each row execute function public.account_approval_on_membership();

create or replace function public.admin_set_approval_rule(p_category text, p_rule text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('accounts');
  if p_category not in ('freelancer','production','labor','planner','internal') then raise exception 'Unknown category'; end if;
  if p_rule not in ('auto','manual') then raise exception 'Choose automatic or manual'; end if;
  insert into public.pilot_settings (key, value) values ('approval_' || p_category, p_rule) on conflict (key) do update set value = excluded.value;
end $$;

create or replace function public.admin_set_auto_approve(p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  perform public.admin_require_fresh('accounts');
  foreach c in array array['freelancer','production','labor','planner','internal'] loop
    insert into public.pilot_settings (key, value) values ('approval_' || c, case when coalesce(p_on, true) then 'auto' else 'manual' end)
    on conflict (key) do update set value = excluded.value;
  end loop;
  insert into public.pilot_settings (key, value) values ('auto_approve', case when coalesce(p_on, true) then 'true' else 'false' end)
  on conflict (key) do update set value = excluded.value;
end $$;

-- 4. Company verification.
alter table public.orgs add column verified_at timestamptz, add column verified_by uuid, add column verify_note text;
create or replace function public.admin_company_verify(p_org uuid, p_verified boolean, p_note text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('accounts');
  update public.orgs set verified_at = case when p_verified then now() end, verified_by = case when p_verified then auth.uid() end,
    verify_note = nullif(left(trim(coalesce(p_note, '')), 400), '') where id = p_org;
  if not found then raise exception 'Company not found'; end if;
end $$;
create or replace function public.admin_companies() returns table (org_id uuid, name text, kind text, verified_at timestamptz, verify_note text, members int, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','billing','support']);
  return query select o.id, o.name, o.kind::text, o.verified_at, o.verify_note, (select count(*)::int from public.memberships m where m.org_id = o.id), o.created_at
  from public.orgs o order by o.name;
end $$;

-- 5. Plan catalog (editable; replaces the plan list that was in code).
create table public.plans (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  acct text not null check (acct in ('free','production','labor','planner')),
  name text not null, description text,
  monthly_price numeric(10,2) not null default 0 check (monthly_price >= 0),
  annual_price numeric(10,2) check (annual_price >= 0),
  pct numeric(5,2) not null default 0 check (pct between 0 and 50),
  booking_fee jsonb not null default '{}',
  trial_days int not null default 0 check (trial_days between 0 and 365),
  features text[] not null default '{}', limits jsonb not null default '{}',
  ad_free boolean not null default false, markets text[] not null default '{}',
  promo boolean not null default false, promo_ends date,
  status text not null default 'active' check (status in ('draft','active','archived')),
  sort int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid);
alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to authenticated;
create policy plans_select on public.plans for select to authenticated using (status = 'active' or public.admin_can('billing') or public.admin_can('support'));

insert into public.plans (code, acct, name, monthly_price, annual_price, pct, trial_days, features, limits, ad_free, sort) values
  ('free_basic','free','Basic',0,null,0,0,array['Instant gig alerts','Schedule, bulletin, tasks and invoices'],'{}',false,1),
  ('free_pro','free','Pro',9.99,99.90,0,0,array['Everything in Basic','Pro badge on your profile','Earnings report','Priority placement in company searches','Saved invoice templates','Calendar sync','No ads'],'{}',true,2),
  ('co_pct','production','Pay as you do business',0,null,3,0,array['3% of completed payments','10 staff seats included','$15 per extra seat','No ads'],'{"seats":10,"extra_seat":15}',true,1),
  ('co_flat','production','Flat monthly',300,3000,0,0,array['No percentage fees','25 staff seats included','$10 per extra seat','No ads'],'{"seats":25,"extra_seat":10}',true,2),
  ('lab_pct','labor','Pay as you do business',0,null,3,0,array['3% of completed payments','10 staff seats included','$15 per extra seat','No ads'],'{"seats":10,"extra_seat":15}',true,1),
  ('lab_flat','labor','Flat monthly',150,1500,0,0,array['No percentage fees','25 staff seats included','$10 per extra seat','No ads'],'{"seats":25,"extra_seat":10}',true,2),
  ('pl_basic','planner','Event Planner Basic',0,null,0,0,array['1 active event you create','Find AV Services and quote requests'],'{"active_events":1}',false,1),
  ('pl_std','planner','Event Planner Pro',29.95,299.50,0,90,array['Unlimited active events','3-month free trial','Everything in Basic','No ads'],'{}',true,2);

create table public.plan_price_changes (
  id uuid primary key default gen_random_uuid(), plan_code text not null references public.plans(code),
  monthly_price numeric(10,2) not null, annual_price numeric(10,2), pct numeric(5,2) not null default 0,
  effective_on date not null, applies_to_existing boolean not null default false,
  status text not null default 'scheduled' check (status in ('scheduled','applied','cancelled')),
  created_by uuid, created_at timestamptz not null default now(), applied_at timestamptz, note text);
alter table public.plan_price_changes enable row level security;
revoke all on public.plan_price_changes from anon, authenticated;

-- Membership records gain interval, renewal, locked (legacy) price, complimentary, discount and fee-waiver fields.
alter table public.sandbox_plans drop constraint sandbox_plans_status_check;
alter table public.sandbox_plans add constraint sandbox_plans_status_check check (status in ('trial','active','paused','canceled','expired'));
alter table public.sandbox_plans
  add column billing_interval text not null default 'month' check (billing_interval in ('month','year')),
  add column auto_renew boolean not null default true,
  add column locked_price numeric(10,2), add column locked_pct numeric(5,2),
  add column price_locked boolean not null default false,
  add column comp_until date, add column discount_pct numeric(5,2) check (discount_pct between 0 and 100), add column discount_amount numeric(10,2) check (discount_amount >= 0),
  add column discount_until date, add column fee_waiver_until date;

-- Lock the price at the moment a plan is set (new subscribers pay the catalog price; existing ones keep theirs).
create or replace function public.sandbox_plans_lock_price() returns trigger language plpgsql security definer set search_path = '' as $$
declare pl public.plans;
begin
  if tg_op = 'INSERT' or new.plan is distinct from old.plan or new.billing_interval is distinct from old.billing_interval then
    if tg_op = 'INSERT' or new.locked_price is not distinct from old.locked_price then
      select * into pl from public.plans where code = new.plan;
      if found then
        new.locked_price := case when new.billing_interval = 'year' then coalesce(pl.annual_price, pl.monthly_price * 12) else pl.monthly_price end;
        new.locked_pct := pl.pct;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger sandbox_plans_lock_price before insert or update on public.sandbox_plans for each row execute function public.sandbox_plans_lock_price();
update public.sandbox_plans sp set locked_price = pl.monthly_price, locked_pct = pl.pct from public.plans pl where pl.code = sp.plan;

-- What a membership costs per month right now (0 while complimentary, in a trial, paused or ended).
create or replace function public.membership_monthly(sp public.sandbox_plans) returns numeric language sql stable set search_path = '' as $$
  select case
    when sp.plan is null or sp.status in ('canceled','expired','paused') then 0
    when sp.comp_until is not null and sp.comp_until >= public.pilot_today() then 0
    when sp.status = 'trial' and coalesce(sp.trial_ends, public.pilot_today()) >= public.pilot_today() then 0
    else greatest(0, round(
      (case when sp.billing_interval = 'year' then coalesce(sp.locked_price, 0) / 12 else coalesce(sp.locked_price, 0) end)
      * (1 - case when sp.discount_until is null or sp.discount_until >= public.pilot_today() then coalesce(sp.discount_pct, 0) else 0 end / 100)
      - case when sp.discount_until is null or sp.discount_until >= public.pilot_today() then coalesce(sp.discount_amount, 0) / case when sp.billing_interval = 'year' then 12 else 1 end else 0 end, 2)) end $$;

create table public.membership_grants (
  id uuid primary key default gen_random_uuid(), payer uuid not null, plan_code text not null references public.plans(code),
  starts_on date not null default current_date, ends_on date not null, reason text, created_by uuid, created_at timestamptz not null default now(), revoked_at timestamptz);
create table public.membership_history (
  id bigserial primary key, payer uuid not null, at timestamptz not null default now(), by uuid, action text not null,
  before jsonb, after jsonb, reason text, batch_id uuid);
create index on public.membership_history (payer, at desc);
alter table public.membership_grants enable row level security;
alter table public.membership_history enable row level security;
revoke all on public.membership_grants, public.membership_history from anon, authenticated;
revoke all on sequence public.membership_history_id_seq from anon, authenticated;

-- Catalog as before (same first columns), now read from the table.
drop function public.plan_catalog();
create function public.plan_catalog() returns table (code text, acct text, name text, price numeric, trial int, annual_price numeric, pct numeric,
  trial_days int, features text[], limits jsonb, ad_free boolean, markets text[], promo boolean, promo_ends date, status text, description text, sort int, booking_fee jsonb)
language sql stable security definer set search_path = '' as $$
  select p.code, p.acct, p.name, p.monthly_price, (p.trial_days / 30), p.annual_price, p.pct, p.trial_days, p.features, p.limits, p.ad_free, p.markets,
    p.promo, p.promo_ends, p.status, p.description, p.sort, p.booking_fee
  from public.plans p order by p.acct, p.sort, p.name $$;
grant execute on function public.plan_catalog() to authenticated;

-- Members choose a plan (now from the catalog, monthly or annual, market-aware).
drop function if exists public.choose_sandbox_plan(text);
create function public.choose_sandbox_plan(p_plan text, p_interval text default 'month') returns void language plpgsql security definer set search_path = '' as $$
declare m record; v_payer uuid; v_pk text; v_kind text; pl public.plans; cur public.sandbox_plans; starts_trial boolean; v_price numeric; v_city text;
begin
  select x.org_id, x.role, o.kind into m from public.memberships x join public.orgs o on o.id = x.org_id where x.user_id = auth.uid() order by x.org_id limit 1;
  if m.org_id is null then v_payer := auth.uid(); v_pk := 'user'; v_kind := 'free';
  else
    if m.role <> 'admin' then raise exception 'Only a company admin can change the plan'; end if;
    v_payer := m.org_id; v_pk := 'org'; v_kind := m.kind;
  end if;
  select * into pl from public.plans where code = p_plan and acct = v_kind and status = 'active' and (not promo or promo_ends is null or promo_ends >= public.pilot_today());
  if not found then raise exception 'That plan is not offered for your account type'; end if;
  if cardinality(pl.markets) > 0 then
    select lower(coalesce(city, '')) into v_city from public.profiles where id = auth.uid();
    if not exists (select 1 from unnest(pl.markets) mk where v_city like '%' || lower(mk) || '%') then raise exception 'That plan isn''t available in your area yet'; end if;
  end if;
  if p_interval not in ('month','year') then raise exception 'Choose monthly or annual'; end if;
  if p_interval = 'year' and pl.annual_price is null then raise exception 'This plan has no annual option'; end if;
  v_price := case when p_interval = 'year' then pl.annual_price else pl.monthly_price end;
  select * into cur from public.sandbox_plans sp where sp.payer = v_payer;
  if cur.plan = p_plan and cur.billing_interval = p_interval and cur.status not in ('canceled','expired') then raise exception 'You are already on that plan'; end if;
  starts_trial := pl.trial_days > 0 and cur.payer is null;
  insert into public.sandbox_plans as sp (payer, payer_kind, plan, status, started_on, renews_on, trial_ends, changed_by, updated_at, billing_interval, auto_renew)
  values (v_payer, v_pk, p_plan, case when starts_trial then 'trial' else 'active' end, public.pilot_today(),
          case when v_price > 0 then case when starts_trial then public.pilot_today() + pl.trial_days
            else (public.pilot_today() + case when p_interval = 'year' then interval '1 year' else interval '1 month' end)::date end end,
          case when starts_trial then public.pilot_today() + pl.trial_days end, auth.uid(), now(), p_interval, true)
  on conflict on constraint sandbox_plans_pkey do update set plan = excluded.plan, status = excluded.status, started_on = excluded.started_on, renews_on = excluded.renews_on,
    trial_ends = excluded.trial_ends, changed_by = excluded.changed_by, updated_at = now(), billing_interval = excluded.billing_interval, auto_renew = true,
    price_locked = false;
  insert into public.membership_history (payer, by, action, before, after) values (v_payer, auth.uid(), 'member.choose_plan', to_jsonb(cur),
    (select to_jsonb(s) from public.sandbox_plans s where s.payer = v_payer));
  if v_price > 0 and not starts_trial then
    insert into public.sandbox_charges (payer, descr, amount) values (v_payer, pl.name || case when p_interval = 'year' then ' plan, first year (sandbox)' else ' plan, first month (sandbox)' end, v_price);
  end if;
end $$;
grant execute on function public.choose_sandbox_plan(text, text) to authenticated;

-- 6. Plan editor (Billing permission; changes need a fresh sign-in).
create or replace function public.admin_plans() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return jsonb_build_object(
    'plans', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object(
        'subscribers', (select count(*) from public.sandbox_plans s where s.plan = p.code and s.status in ('trial','active','paused')),
        'legacy', (select count(*) from public.sandbox_plans s where s.plan = p.code and s.status in ('trial','active','paused')
                   and s.locked_price is distinct from case when s.billing_interval = 'year' then p.annual_price else p.monthly_price end))
      order by p.acct, p.sort, p.name) from public.plans p), '[]'),
    'changes', coalesce((select jsonb_agg(to_jsonb(c) order by c.effective_on desc) from public.plan_price_changes c), '[]'));
end $$;

create or replace function public.admin_plan_save(p_code text, p_new boolean, p_acct text, p_name text, p_description text, p_monthly numeric, p_annual numeric,
  p_pct numeric, p_trial_days int, p_features text[], p_limits jsonb, p_ad_free boolean, p_markets text[], p_promo boolean, p_promo_ends date, p_booking_fee jsonb, p_sort int)
returns text language plpgsql security definer set search_path = '' as $$
declare v_code text := lower(trim(coalesce(p_code, '')));
begin
  perform public.admin_require_fresh('billing');
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Give the plan a name'; end if;
  if p_new then
    if v_code = '' then v_code := left(regexp_replace(lower(p_acct || '_' || p_name), '[^a-z0-9]+', '_', 'g'), 40); end if;
    if exists (select 1 from public.plans where code = v_code) then v_code := left(v_code, 34) || '_' || substr(md5(random()::text), 1, 5); end if;
    if p_acct not in ('free','production','labor','planner') then raise exception 'Choose who the plan is for'; end if;
    insert into public.plans (code, acct, name, status, updated_by) values (v_code, p_acct, trim(p_name), 'draft', auth.uid());
  elsif not exists (select 1 from public.plans where code = v_code) then raise exception 'Plan not found';
  end if;
  update public.plans set name = left(trim(p_name), 80), description = nullif(left(trim(coalesce(p_description, '')), 600), ''),
    monthly_price = coalesce(p_monthly, 0), annual_price = p_annual, pct = coalesce(p_pct, 0), trial_days = coalesce(p_trial_days, 0),
    features = coalesce(array(select left(trim(f), 160) from unnest(p_features) f where trim(f) <> ''), '{}'),
    limits = coalesce(p_limits, '{}'), ad_free = coalesce(p_ad_free, false),
    markets = coalesce(array(select trim(x) from unnest(p_markets) x where trim(x) <> ''), '{}'),
    promo = coalesce(p_promo, false), promo_ends = p_promo_ends, booking_fee = coalesce(p_booking_fee, '{}'), sort = coalesce(p_sort, sort),
    updated_at = now(), updated_by = auth.uid()
  where code = v_code;
  return v_code;
end $$;

create or replace function public.admin_plan_duplicate(p_code text) returns text language plpgsql security definer set search_path = '' as $$
declare v_new text;
begin
  perform public.admin_require_fresh('billing');
  v_new := left(p_code, 32) || '_copy_' || substr(md5(random()::text), 1, 4);
  insert into public.plans (code, acct, name, description, monthly_price, annual_price, pct, booking_fee, trial_days, features, limits, ad_free, markets, promo, promo_ends, status, sort, updated_by)
  select v_new, acct, name || ' (copy)', description, monthly_price, annual_price, pct, booking_fee, trial_days, features, limits, ad_free, markets, promo, promo_ends, 'draft', sort + 1, auth.uid()
  from public.plans where code = p_code;
  if not found then raise exception 'Plan not found'; end if;
  return v_new;
end $$;

create or replace function public.admin_plan_status(p_code text, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('billing');
  if p_status not in ('draft','active','archived') then raise exception 'Unknown status'; end if;
  update public.plans set status = p_status, updated_at = now(), updated_by = auth.uid() where code = p_code;
  if not found then raise exception 'Plan not found'; end if;
end $$;

-- Future price changes. New subscribers get the new price from the effective date; existing subscribers keep their
-- locked price unless "applies to existing" is chosen, which for an increase needs 30 days' notice (they are notified now).
create or replace function public.admin_plan_schedule_price(p_code text, p_monthly numeric, p_annual numeric, p_pct numeric, p_effective_on date, p_existing boolean, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare pl public.plans; v_id uuid; r record;
begin
  perform public.admin_require_fresh('billing');
  select * into pl from public.plans where code = p_code;
  if not found then raise exception 'Plan not found'; end if;
  if p_effective_on is null or p_effective_on <= public.pilot_today() then raise exception 'Pick an effective date after today'; end if;
  if coalesce(p_existing, false) and (coalesce(p_monthly, 0) > pl.monthly_price or coalesce(p_annual, 0) > coalesce(pl.annual_price, 0) or coalesce(p_pct, 0) > pl.pct)
     and p_effective_on < public.pilot_today() + 30 then
    raise exception 'Raising the price for existing subscribers needs at least 30 days'' notice. Pick a date on or after %.', public.pilot_today() + 30;
  end if;
  insert into public.plan_price_changes (plan_code, monthly_price, annual_price, pct, effective_on, applies_to_existing, created_by, note)
  values (p_code, coalesce(p_monthly, 0), p_annual, coalesce(p_pct, 0), p_effective_on, coalesce(p_existing, false), auth.uid(), nullif(trim(coalesce(p_note, '')), '')) returning id into v_id;
  if coalesce(p_existing, false) then
    for r in select payer, payer_kind from public.sandbox_plans where plan = p_code and status in ('trial','active','paused') and not price_locked loop
      perform public.membership_notify(r.payer, r.payer_kind, pl.name || ' plan price changes on ' || to_char(p_effective_on, 'Mon DD, YYYY') || '. See Plans & Billing.');
    end loop;
  end if;
  perform public.admin_audit_write('plan.schedule_price', 'plan', p_code, to_jsonb(pl), jsonb_build_object('monthly', p_monthly, 'annual', p_annual, 'pct', p_pct,
    'effective_on', p_effective_on, 'existing', p_existing), p_note);
  return v_id;
end $$;

create or replace function public.admin_plan_cancel_price(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('billing');
  update public.plan_price_changes set status = 'cancelled' where id = p_id and status = 'scheduled';
  if not found then raise exception 'Only a scheduled change can be cancelled'; end if;
end $$;

-- 7. Membership changes: one function used by single and bulk changes alike.
create or replace function public.membership_notify(p_payer uuid, p_kind text, p_title text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'org' then perform public.notify_org(p_payer, null, 'membership', p_title, '/plans');
  else perform public.notify_user(p_payer, null, 'membership', p_title, '/plans'); end if;
exception when others then null; -- a notice must never block the change itself
end $$;

create or replace function public.payer_info(p_payer uuid) returns table (payer_kind text, acct text, name text, category text)
language sql stable security definer set search_path = '' as $$
  select 'org'::text, o.kind::text, o.name, o.kind::text from public.orgs o where o.id = p_payer
  union all
  select 'user'::text, 'free'::text, p.full_name, public.account_category(p.id) from public.profiles p where p.id = p_payer and not exists (select 1 from public.orgs o where o.id = p_payer) $$;

create or replace function public.membership_apply(p_payer uuid, p_action text, p_params jsonb, p_reason text, p_batch uuid, p_actor uuid, p_notice boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare cur public.sandbox_plans; aft public.sandbox_plans; pi record; pl public.plans; v_int text; v_price numeric; old_m numeric; new_m numeric;
  d date; n int; today date := public.pilot_today(); msg text;
begin
  select * into pi from public.payer_info(p_payer);
  if pi.payer_kind is null then raise exception 'Account not found'; end if;
  select * into cur from public.sandbox_plans where payer = p_payer for update;
  if p_action = 'change_plan' then
    select * into pl from public.plans where code = p_params ->> 'plan';
    if not found or pl.acct <> pi.acct then raise exception 'That plan isn''t offered for this account type'; end if;
    if pl.status = 'draft' then raise exception 'Publish the plan before moving accounts onto it'; end if;
    v_int := coalesce(nullif(p_params ->> 'interval', ''), cur.billing_interval, 'month');
    if v_int = 'year' and pl.annual_price is null then raise exception 'This plan has no annual price'; end if;
    v_price := case when v_int = 'year' then pl.annual_price else pl.monthly_price end;
    if cur.plan = pl.code and cur.billing_interval = v_int and cur.status not in ('canceled','expired') then raise exception 'Already on this plan'; end if;
    old_m := case when cur.plan is not null and cur.status in ('active','trial','paused') then
      case when cur.billing_interval = 'year' then coalesce(cur.locked_price, 0) / 12 else coalesce(cur.locked_price, 0) end else 0 end;
    new_m := case when v_int = 'year' then v_price / 12 else v_price end;
    if (new_m > old_m + 0.004 or pl.pct > coalesce(cur.locked_pct, 0)) and cur.plan is not null and cur.status in ('active','trial','paused')
       and not coalesce((p_params ->> 'consent')::boolean, false) and not coalesce(p_notice, false) then
      raise exception 'This raises what the account pays. Tick "customer agreed", or schedule it at least 30 days ahead so they get notice.';
    end if;
    insert into public.sandbox_plans as sp (payer, payer_kind, plan, status, started_on, renews_on, trial_ends, changed_by, updated_at, billing_interval, locked_price, locked_pct)
    values (p_payer, pi.payer_kind, pl.code,
      case when pl.trial_days > 0 and v_price > 0 and (cur.payer is null or coalesce((p_params ->> 'start_trial')::boolean, false)) then 'trial'
           when cur.status = 'trial' and cur.trial_ends >= today then 'trial' else 'active' end,
      today,
      case when v_price > 0 then (today + case when v_int = 'year' then interval '1 year' else interval '1 month' end)::date end,
      case when pl.trial_days > 0 and v_price > 0 and (cur.payer is null or coalesce((p_params ->> 'start_trial')::boolean, false)) then today + pl.trial_days
           when cur.status = 'trial' and cur.trial_ends >= today then cur.trial_ends end,
      p_actor, now(), v_int, v_price, pl.pct)
    on conflict on constraint sandbox_plans_pkey do update set plan = excluded.plan, status = excluded.status, started_on = excluded.started_on,
      renews_on = excluded.renews_on, trial_ends = excluded.trial_ends, changed_by = excluded.changed_by, updated_at = now(),
      billing_interval = excluded.billing_interval, locked_price = excluded.locked_price, locked_pct = excluded.locked_pct, price_locked = false;
    msg := 'Your plan changed to ' || pl.name || '.';
  else
    if cur.payer is null and p_action <> 'premium_access' then raise exception 'No plan yet. Give the account a plan first.'; end if;
    if p_action = 'comp' then
      d := (p_params ->> 'until')::date;
      if d is null or d < today then raise exception 'Pick an end date for the complimentary period'; end if;
      update public.sandbox_plans set comp_until = d, changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Your membership is complimentary until ' || to_char(d, 'Mon DD, YYYY') || '.';
    elsif p_action = 'end_comp' then
      update public.sandbox_plans set comp_until = null, changed_by = p_actor, updated_at = now() where payer = p_payer;
    elsif p_action = 'extend_trial' then
      n := (p_params ->> 'days')::int;
      if n is null or n not between 1 and 365 then raise exception 'Extend by 1 to 365 days'; end if;
      if cur.status not in ('trial','active') then raise exception 'Only a trial or active membership can get a trial extension'; end if;
      update public.sandbox_plans set status = 'trial', trial_ends = greatest(coalesce(trial_ends, today), today) + n,
        renews_on = case when renews_on is not null then greatest(renews_on, greatest(coalesce(trial_ends, today), today) + n) end,
        changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Your free trial was extended by ' || n || ' days.';
    elsif p_action = 'discount' then
      if (p_params ->> 'pct') is null and (p_params ->> 'amount') is null then raise exception 'Enter a percent or an amount off'; end if;
      if coalesce((p_params ->> 'pct')::numeric, 0) not between 0 and 100 or coalesce((p_params ->> 'amount')::numeric, 0) < 0 then raise exception 'Discount out of range'; end if;
      update public.sandbox_plans set discount_pct = nullif((p_params ->> 'pct')::numeric, 0), discount_amount = nullif((p_params ->> 'amount')::numeric, 0),
        discount_until = (p_params ->> 'until')::date, changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'A discount was added to your membership.';
    elsif p_action = 'end_discount' then
      update public.sandbox_plans set discount_pct = null, discount_amount = null, discount_until = null, changed_by = p_actor, updated_at = now() where payer = p_payer;
    elsif p_action = 'waive_fees' then
      d := (p_params ->> 'until')::date;
      if d is null or d < today then raise exception 'Pick when the fee waiver ends'; end if;
      update public.sandbox_plans set fee_waiver_until = d, changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Platform fees are waived for your account until ' || to_char(d, 'Mon DD, YYYY') || '.';
    elsif p_action = 'premium_access' then
      select * into pl from public.plans where code = p_params ->> 'plan';
      if not found or pl.acct <> pi.acct then raise exception 'That plan isn''t offered for this account type'; end if;
      d := (p_params ->> 'until')::date;
      if d is null or d < today then raise exception 'Pick when the premium access ends'; end if;
      insert into public.membership_grants (payer, plan_code, starts_on, ends_on, reason, created_by) values (p_payer, pl.code, today, d, p_reason, p_actor);
      msg := 'You have ' || pl.name || ' features until ' || to_char(d, 'Mon DD, YYYY') || '.';
    elsif p_action = 'renewal' then
      update public.sandbox_plans set auto_renew = coalesce((p_params ->> 'auto_renew')::boolean, auto_renew),
        renews_on = case when p_params ? 'renews_on' then (p_params ->> 'renews_on')::date else renews_on end,
        expires_on = case when p_params ? 'expires_on' then (p_params ->> 'expires_on')::date else expires_on end,
        changed_by = p_actor, updated_at = now() where payer = p_payer;
    elsif p_action = 'pause' then
      if cur.status in ('canceled','expired','paused') then raise exception 'Membership is not active'; end if;
      update public.sandbox_plans set status = 'paused', changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Your membership access is paused. Contact MyAVSpace support with questions.';
    elsif p_action = 'resume' then
      if cur.status <> 'paused' then raise exception 'Membership is not paused'; end if;
      update public.sandbox_plans set status = case when trial_ends >= today then 'trial' else 'active' end, changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Your membership access is back on.';
    elsif p_action = 'lock_price' then
      update public.sandbox_plans set price_locked = coalesce((p_params ->> 'on')::boolean, true), changed_by = p_actor, updated_at = now() where payer = p_payer;
    elsif p_action = 'cancel' then
      if cur.status in ('canceled','expired') then raise exception 'Already ended'; end if;
      update public.sandbox_plans set status = 'canceled', auto_renew = false, renews_on = null, changed_by = p_actor, updated_at = now() where payer = p_payer;
      msg := 'Your membership was canceled.';
    else raise exception 'Unknown membership action';
    end if;
  end if;
  select * into aft from public.sandbox_plans where payer = p_payer;
  insert into public.membership_history (payer, by, action, before, after, reason, batch_id)
  values (p_payer, p_actor, p_action, to_jsonb(cur), to_jsonb(aft) || case when p_action = 'premium_access' then jsonb_build_object('grant', p_params) else '{}' end, p_reason, p_batch);
  if msg is not null then perform public.membership_notify(p_payer, pi.payer_kind, msg); end if;
end $$;

-- 8. Account changes used by bulk actions (admins and your own account are always left out).
create or replace function public.account_apply(p_user uuid, p_action text, p_params jsonb, p_reason text, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d timestamptz;
begin
  if p_user = p_actor then raise exception 'Your own account is left out'; end if;
  if exists (select 1 from public.admin_members where user_id = p_user and status = 'active') then raise exception 'Administrators are managed in the Security Center'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Account not found'; end if;
  perform set_config('mavs.reason', coalesce(p_reason, ''), true);
  insert into public.account_controls (user_id) values (p_user) on conflict do nothing;
  if p_action in ('approve','pending','reject') then
    update public.account_controls set approval = case p_action when 'approve' then 'approved' when 'pending' then 'pending' else 'rejected' end,
      approval_note = nullif(left(trim(coalesce(p_params ->> 'note', '')), 400), ''), approval_at = now(), approval_by = p_actor, updated_at = now() where user_id = p_user;
  elsif p_action = 'block' then
    update public.account_controls set blocked = true, blocked_reason = nullif(left(trim(coalesce(p_reason, '')), 400), ''), blocked_at = now(), blocked_by = p_actor, updated_at = now() where user_id = p_user;
  elsif p_action = 'unblock' then
    update public.account_controls set blocked = false, blocked_reason = null, blocked_at = null, blocked_by = p_actor, updated_at = now() where user_id = p_user;
  elsif p_action = 'suspend' then
    d := (p_params ->> 'until')::timestamptz;
    if d is null or d <= now() then raise exception 'Pick a suspension end date in the future'; end if;
    update public.account_controls set suspended_until = d, suspend_reason = nullif(left(trim(coalesce(p_reason, '')), 400), ''), suspended_at = now(), suspended_by = p_actor, updated_at = now() where user_id = p_user;
  elsif p_action = 'reactivate' then
    update public.account_controls set suspended_until = null, suspend_reason = null, suspended_at = null, suspended_by = p_actor, updated_at = now() where user_id = p_user;
  elsif p_action = 'add_note' then
    if length(trim(coalesce(p_params ->> 'note', ''))) < 2 then raise exception 'Write the note'; end if;
    update public.account_controls set admin_note = left(trim(both from coalesce(admin_note || E'\n', '') || to_char(now() at time zone 'America/New_York', 'Mon DD') || ': ' || trim(p_params ->> 'note')), 2000), updated_at = now() where user_id = p_user;
  else raise exception 'Unknown account action';
  end if;
end $$;

-- 9. Bulk changes as saved batches: preview (an exact dry run), confirm, optional second-admin approval, run once.
create table public.admin_batches (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('membership','account')), action text not null, params jsonb not null default '{}',
  selection text, target_ids uuid[] not null, target_count int not null, all_members boolean not null default false,
  reason text not null, effective_on date, needs_approval boolean not null default false,
  status text not null default 'draft' check (status in ('draft','awaiting_approval','scheduled','queued','running','done','cancelled')),
  preview jsonb, results jsonb, ok_count int, fail_count int,
  created_by uuid not null, created_at timestamptz not null default now(), approved_by uuid, approved_at timestamptz,
  started_at timestamptz, finished_at timestamptz, cancelled_by uuid);
alter table public.admin_batches enable row level security;
revoke all on public.admin_batches from anon, authenticated;

create or replace function public.batch_perm(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'membership' then 'billing' else 'accounts' end $$;

-- Applies one target; errors are returned, not raised. With p_dry the change is made and then rolled back (preview).
create or replace function public.batch_apply_one(b public.admin_batches, p_target uuid, p_dry boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; bef jsonb; aft jsonb; mb numeric := 0; ma numeric := 0; nm text; notice boolean := b.effective_on is not null and b.effective_on >= b.created_at::date + 30;
begin
  if b.kind = 'membership' then
    select name into nm from public.payer_info(p_target);
    select to_jsonb(s), public.membership_monthly(s) into bef, mb from public.sandbox_plans s where s.payer = p_target;
  else
    select full_name into nm from public.profiles where id = p_target;
    select jsonb_build_object('approval', coalesce(c.approval, 'approved'), 'blocked', coalesce(c.blocked, false), 'suspended_until', c.suspended_until) into bef
    from public.profiles p left join public.account_controls c on c.user_id = p.id where p.id = p_target;
  end if;
  mb := coalesce(mb, 0);
  begin
    if b.kind = 'membership' then perform public.membership_apply(p_target, b.action, b.params, b.reason, b.id, b.created_by, notice);
      select to_jsonb(s), public.membership_monthly(s) into aft, ma from public.sandbox_plans s where s.payer = p_target;
    else perform public.account_apply(p_target, b.action, b.params, b.reason, b.created_by);
      select jsonb_build_object('approval', c.approval, 'blocked', c.blocked, 'suspended_until', c.suspended_until) into aft from public.account_controls c where c.user_id = p_target;
    end if;
    res := jsonb_build_object('id', p_target, 'name', nm, 'ok', true, 'before', bef, 'after', aft, 'monthly_before', mb, 'monthly_after', coalesce(ma, 0));
    if p_dry then raise exception using errcode = 'P0099', message = 'preview'; end if;
  exception
    when sqlstate 'P0099' then null;
    when others then res := jsonb_build_object('id', p_target, 'name', nm, 'ok', false, 'error', sqlerrm, 'before', bef, 'monthly_before', mb, 'monthly_after', mb);
  end;
  return res;
end $$;

create or replace function public.admin_batch_create(p_kind text, p_action text, p_params jsonb, p_targets uuid[], p_selection text, p_reason text,
  p_effective_on date, p_all boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches; t uuid; rows jsonb := '[]'; r jsonb; ok int := 0; bad int := 0; mb numeric := 0; ma numeric := 0; up int := 0; down int := 0;
begin
  if p_kind not in ('membership','account') then raise exception 'Unknown kind of change'; end if;
  perform public.admin_require_fresh(public.batch_perm(p_kind));
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for the change'; end if;
  if p_effective_on is not null and p_effective_on < public.pilot_today() then raise exception 'The effective date can''t be in the past'; end if;
  p_targets := array(select distinct x from unnest(p_targets) x where x is not null);
  if cardinality(p_targets) = 0 then raise exception 'Select at least one account'; end if;
  if cardinality(p_targets) > 5000 then raise exception 'Up to 5,000 accounts per change'; end if;
  insert into public.admin_batches (kind, action, params, selection, target_ids, target_count, all_members, reason, effective_on, needs_approval, created_by)
  values (p_kind, p_action, coalesce(p_params, '{}'), left(p_selection, 400), p_targets, cardinality(p_targets), coalesce(p_all, false), trim(p_reason),
    case when p_effective_on > public.pilot_today() then p_effective_on end, cardinality(p_targets) > 25 or coalesce(p_all, false), auth.uid())
  returning * into b;
  foreach t in array p_targets loop
    r := public.batch_apply_one(b, t, true);
    rows := rows || r;
    if (r ->> 'ok')::boolean then ok := ok + 1; else bad := bad + 1; end if;
    mb := mb + coalesce((r ->> 'monthly_before')::numeric, 0); ma := ma + coalesce((r ->> 'monthly_after')::numeric, 0);
    if (r ->> 'monthly_after')::numeric > (r ->> 'monthly_before')::numeric then up := up + 1; elsif (r ->> 'monthly_after')::numeric < (r ->> 'monthly_before')::numeric then down := down + 1; end if;
  end loop;
  update public.admin_batches set preview = jsonb_build_object('rows', rows, 'ok', ok, 'fail', bad, 'monthly_before', mb, 'monthly_after', ma, 'increases', up, 'decreases', down)
  where id = b.id;
  return b.id;
end $$;

create or replace function public.batch_execute(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches; t uuid; r jsonb; res jsonb := '[]'; ok int := 0; bad int := 0;
begin
  -- Run once: only a queued batch can start; the status change is atomic.
  update public.admin_batches set status = 'running', started_at = now() where id = p_id and status = 'queued' returning * into b;
  if not found then raise exception 'This change has already run or isn''t ready'; end if;
  foreach t in array b.target_ids loop
    r := public.batch_apply_one(b, t, false);
    res := res || (r - 'before' - 'after');
    if (r ->> 'ok')::boolean then ok := ok + 1; else bad := bad + 1; end if;
  end loop;
  update public.admin_batches set status = 'done', finished_at = now(), results = res, ok_count = ok, fail_count = bad where id = p_id;
  insert into public.admin_audit (admin_id, admin_email, action, target_type, target_id, after, reason, session_id)
  values (b.created_by, (select email from auth.users where id = b.created_by), 'batch.' || b.kind || '.' || b.action, 'batch', b.id::text,
    jsonb_build_object('targets', b.target_count, 'ok', ok, 'failed', bad, 'params', b.params, 'approved_by', b.approved_by, 'selection', b.selection), b.reason, public.jwt_session());
end $$;

create or replace function public.batch_release(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches;
begin
  select * into b from public.admin_batches where id = p_id;
  if b.effective_on is not null and b.effective_on > public.pilot_today() then
    update public.admin_batches set status = 'scheduled' where id = p_id;
    return 'scheduled';
  end if;
  update public.admin_batches set status = 'queued' where id = p_id;
  perform public.batch_execute(p_id);
  return 'done';
end $$;

create or replace function public.admin_batch_submit(p_id uuid, p_confirm int) returns text language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches;
begin
  select * into b from public.admin_batches where id = p_id for update;
  if not found then raise exception 'Change not found'; end if;
  perform public.admin_require_fresh(public.batch_perm(b.kind));
  if b.created_by <> auth.uid() then raise exception 'Only the admin who prepared this change can submit it'; end if;
  if b.status <> 'draft' then raise exception 'This change was already submitted'; end if;
  if coalesce(p_confirm, -1) <> b.target_count then raise exception 'Type the number of accounts (%) to confirm', b.target_count; end if;
  if b.needs_approval then
    update public.admin_batches set status = 'awaiting_approval' where id = p_id;
    perform public.security_alert('approval_needed', auth.uid(), (select email from auth.users where id = auth.uid()),
      'A bulk ' || b.kind || ' change (' || b.action || ', ' || b.target_count || ' accounts) is waiting for a second admin''s approval');
    return 'awaiting_approval';
  end if;
  return public.batch_release(p_id);
end $$;

create or replace function public.admin_batch_approve(p_id uuid, p_confirm int) returns text language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches;
begin
  select * into b from public.admin_batches where id = p_id for update;
  if not found then raise exception 'Change not found'; end if;
  perform public.admin_require_fresh(public.batch_perm(b.kind));
  if b.created_by = auth.uid() then raise exception 'A second administrator has to approve this change'; end if;
  if b.status <> 'awaiting_approval' then raise exception 'This change isn''t waiting for approval'; end if;
  if coalesce(p_confirm, -1) <> b.target_count then raise exception 'Type the number of accounts (%) to confirm', b.target_count; end if;
  update public.admin_batches set approved_by = auth.uid(), approved_at = now() where id = p_id;
  return public.batch_release(p_id);
end $$;

create or replace function public.admin_batch_cancel(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.admin_batches;
begin
  select * into b from public.admin_batches where id = p_id for update;
  if not found then raise exception 'Change not found'; end if;
  perform public.admin_require(public.batch_perm(b.kind));
  if b.status not in ('draft','awaiting_approval','scheduled') then raise exception 'This change can no longer be cancelled'; end if;
  update public.admin_batches set status = 'cancelled', cancelled_by = auth.uid() where id = p_id;
end $$;

create or replace function public.admin_batch_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.admin_batches;
begin
  select * into b from public.admin_batches where id = p_id;
  if not found then raise exception 'Change not found'; end if;
  perform public.admin_require_any(array[public.batch_perm(b.kind), 'support']);
  return to_jsonb(b) - 'target_ids' || jsonb_build_object('me', auth.uid(),
    'created_by_email', (select email from auth.users where id = b.created_by), 'approved_by_email', (select email from auth.users where id = b.approved_by));
end $$;

create or replace function public.admin_batches_list(p_kind text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array[public.batch_perm(p_kind), 'support']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'action', b.action, 'count', b.target_count, 'status', b.status, 'reason', b.reason,
      'effective_on', b.effective_on, 'created_at', b.created_at, 'by', u.email, 'ok', b.ok_count, 'fail', b.fail_count, 'needs_approval', b.needs_approval,
      'selection', b.selection) order by b.created_at desc)
    from (select * from public.admin_batches where kind = p_kind and (status <> 'draft' or (created_by = auth.uid() and created_at > now() - interval '1 day'))
          order by created_at desc limit 60) b left join auth.users u on u.id = b.created_by), '[]');
end $$;

-- One account at a time: the same path, without approval, applied at once or on the chosen date.
create or replace function public.admin_membership_action(p_payer uuid, p_action text, p_params jsonb, p_reason text, p_effective_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid; st text; b public.admin_batches;
begin
  v := public.admin_batch_create('membership', p_action, p_params, array[p_payer], 'single account', p_reason, p_effective_on, false);
  select * into b from public.admin_batches where id = v;
  if not ((b.preview -> 'rows' -> 0 ->> 'ok')::boolean) then
    update public.admin_batches set status = 'cancelled', cancelled_by = auth.uid() where id = v;
    raise exception '%', b.preview -> 'rows' -> 0 ->> 'error';
  end if;
  st := public.admin_batch_submit(v, 1);
  return jsonb_build_object('batch', v, 'status', st);
end $$;

-- 10. Lists and details for the admin pages.
create or replace function public.admin_memberships() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return coalesce((select jsonb_agg(x order by x ->> 'category', x ->> 'name') from (
    select jsonb_build_object('payer', pi.id, 'payer_kind', pi.pk, 'name', pi.name, 'email', pi.email, 'category', pi.category, 'city', pi.city,
      'members', pi.members, 'verified', pi.verified,
      'plan', s.plan, 'plan_name', pl.name, 'status', s.status, 'interval', s.billing_interval, 'locked_price', s.locked_price, 'locked_pct', s.locked_pct,
      'catalog_price', case when s.billing_interval = 'year' then pl.annual_price else pl.monthly_price end, 'price_locked', s.price_locked,
      'monthly', case when s.payer is null then 0 else public.membership_monthly(s) end, 'auto_renew', s.auto_renew,
      'trial_ends', s.trial_ends, 'renews_on', s.renews_on, 'expires_on', s.expires_on, 'started_on', s.started_on,
      'comp_until', s.comp_until, 'discount_pct', s.discount_pct, 'discount_amount', s.discount_amount, 'discount_until', s.discount_until,
      'fee_waiver_until', s.fee_waiver_until,
      'premium', (select jsonb_agg(jsonb_build_object('plan', g.plan_code, 'until', g.ends_on)) from public.membership_grants g
                  where g.payer = pi.id and g.revoked_at is null and g.ends_on >= public.pilot_today()),
      'scheduled', (select count(*) from public.admin_batches b where b.kind = 'membership' and b.status in ('scheduled','awaiting_approval') and pi.id = any(b.target_ids))) x
    from (
      select o.id, 'org'::text pk, o.name, (select u.email::text from public.memberships m join auth.users u on u.id = m.user_id where m.org_id = o.id and m.role = 'admin' order by u.created_at limit 1) email,
        o.kind::text category, null::text city, (select count(*) from public.memberships m where m.org_id = o.id)::int members, o.verified_at is not null verified
      from public.orgs o
      union all
      select p.id, 'user'::text, p.full_name, coalesce(p.email, u.email::text), public.account_category(p.id), p.city, 1, false
      from public.profiles p join auth.users u on u.id = p.id where not exists (select 1 from public.memberships m where m.user_id = p.id)
    ) pi left join public.sandbox_plans s on s.payer = pi.id left join public.plans pl on pl.code = s.plan) t), '[]');
end $$;

create or replace function public.admin_membership_history(p_payer uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['billing','support']);
  return jsonb_build_object(
    'history', coalesce((select jsonb_agg(jsonb_build_object('at', h.at, 'by', u.email, 'action', h.action, 'reason', h.reason, 'batch', h.batch_id,
        'plan_before', h.before ->> 'plan', 'plan_after', h.after ->> 'plan', 'status_before', h.before ->> 'status', 'status_after', h.after ->> 'status',
        'price_before', h.before ->> 'locked_price', 'price_after', h.after ->> 'locked_price', 'grant', h.after -> 'grant') order by h.at desc)
      from public.membership_history h left join auth.users u on u.id = h.by where h.payer = p_payer), '[]'),
    'charges', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.sandbox_charges c where c.payer = p_payer), '[]'),
    'grants', coalesce((select jsonb_agg(to_jsonb(g) order by g.ends_on desc) from public.membership_grants g where g.payer = p_payer), '[]'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'action', b.action, 'status', b.status, 'effective_on', b.effective_on, 'params', b.params))
      from public.admin_batches b where b.kind = 'membership' and b.status in ('scheduled','awaiting_approval') and p_payer = any(b.target_ids)), '[]'));
end $$;

create or replace function public.admin_account_activity(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','support']);
  return jsonb_build_object(
    'registered', (select created_at from auth.users where id = p_user), 'last_sign_in', (select last_sign_in_at from auth.users where id = p_user),
    'activity', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'action', a.action, 'detail', a.detail) order by a.created_at desc)
      from (select * from public.activity where actor = p_user order by created_at desc limit 25) a), '[]'),
    'admin', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'by', a.admin_email, 'action', a.action, 'reason', a.reason) order by a.at desc)
      from (select * from public.admin_audit where target_id = p_user::text order by at desc limit 25) a), '[]'));
end $$;

create or replace function public.admin_log_export(p_what text, p_count int, p_filters jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','billing','support']);
  perform public.admin_audit_write('export.' || left(p_what, 40), 'export', null, null, jsonb_build_object('rows', p_count, 'filters', p_filters), null);
end $$;

create or replace function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := public.pilot_today();
begin
  perform public.admin_require();
  return jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'by_category', (select jsonb_object_agg(c, n) from (select public.account_category(id) c, count(*) n from public.profiles group by 1) x),
    'new_7', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'new_30', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'active_7', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'pending', (select count(*) from public.account_controls where approval = 'pending'),
    'blocked', (select count(*) from public.account_controls where blocked),
    'suspended', (select count(*) from public.account_controls where suspended_until > now()),
    'companies', (select count(*) from public.orgs), 'companies_verified', (select count(*) from public.orgs where verified_at is not null),
    'plans', (select jsonb_agg(jsonb_build_object('plan', coalesce(pl.name, s.plan), 'status', s.status, 'n', s.n)) from
      (select plan, status, count(*) n from public.sandbox_plans group by 1, 2) s left join public.plans pl on pl.code = s.plan),
    'mrr_records', (select coalesce(sum(public.membership_monthly(s)), 0) from public.sandbox_plans s),
    'events', (select count(*) from public.events), 'gigs_open', (select count(*) from public.gigs where coalesce(status, 'open') = 'open'),
    'gigs_total', (select count(*) from public.gigs), 'jobs_total', (select count(*) from public.jobs),
    'quiz_attempts', (select count(*) from public.quiz_attempts), 'quiz_passed', (select count(*) from public.quiz_attempts where passed),
    'verified_techs', (select count(distinct user_id) from public.tech_verifications),
    'open_alerts', (select count(*) from public.security_alerts where ack_at is null),
    'awaiting_approval', (select count(*) from public.admin_batches where status = 'awaiting_approval'),
    'scheduled', (select count(*) from public.admin_batches where status = 'scheduled'),
    'suggestions_open', (select count(*) from public.suggestions));
end $$;

-- 11. Scheduled work (every 15 minutes): scheduled bulk changes and price changes that have come due.
create or replace function public.run_due_admin_jobs() returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.admin_batches where status = 'scheduled' and effective_on <= public.pilot_today() order by created_at loop
    begin
      update public.admin_batches set status = 'queued' where id = r.id and status = 'scheduled';
      if found then perform public.batch_execute(r.id); end if;
    exception when others then
      update public.admin_batches set status = 'done', finished_at = now(), fail_count = target_count, ok_count = 0,
        results = jsonb_build_array(jsonb_build_object('ok', false, 'error', sqlerrm)) where id = r.id;
    end;
  end loop;
  for r in select * from public.plan_price_changes where status = 'scheduled' and effective_on <= public.pilot_today() order by effective_on loop
    update public.plans set monthly_price = r.monthly_price, annual_price = r.annual_price, pct = r.pct, updated_at = now() where code = r.plan_code;
    if r.applies_to_existing then
      update public.sandbox_plans set locked_price = case when billing_interval = 'year' then coalesce(r.annual_price, r.monthly_price * 12) else r.monthly_price end,
        locked_pct = r.pct, updated_at = now()
      where plan = r.plan_code and status in ('trial','active','paused') and not price_locked;
    end if;
    update public.plan_price_changes set status = 'applied', applied_at = now() where id = r.id;
  end loop;
end $$;

-- 12. Audit, grants.
do $$ declare t text; begin
  foreach t in array array['plans','plan_price_changes','membership_grants','admin_batches'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;

revoke execute on function public.membership_apply(uuid,text,jsonb,text,uuid,uuid,boolean), public.account_apply(uuid,text,jsonb,text,uuid),
  public.batch_apply_one(public.admin_batches,uuid,boolean), public.batch_execute(uuid), public.batch_release(uuid), public.run_due_admin_jobs(),
  public.membership_notify(uuid,text,text), public.payer_info(uuid), public.sandbox_plans_lock_price(), public.account_approval_on_membership(),
  public.membership_monthly(public.sandbox_plans) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['admin_all_perms()','admin_set_approval_rule(text,text)','admin_company_verify(uuid,boolean,text)','admin_companies()','admin_plans()',
    'admin_plan_save(text,boolean,text,text,text,numeric,numeric,numeric,integer,text[],jsonb,boolean,text[],boolean,date,jsonb,integer)',
    'admin_plan_duplicate(text)','admin_plan_status(text,text)','admin_plan_schedule_price(text,numeric,numeric,numeric,date,boolean,text)',
    'admin_plan_cancel_price(uuid)','admin_batch_create(text,text,jsonb,uuid[],text,text,date,boolean)','admin_batch_submit(uuid,integer)',
    'admin_batch_approve(uuid,integer)','admin_batch_cancel(uuid)','admin_batch_get(uuid)','admin_batches_list(text)',
    'admin_membership_action(uuid,text,jsonb,text,date)','admin_memberships()','admin_membership_history(uuid)','admin_account_activity(uuid)',
    'admin_log_export(text,integer,jsonb)','admin_overview()','batch_perm(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 13. Run due scheduled changes every 15 minutes.
create extension if not exists pg_cron;
select cron.schedule('mavs-admin-due-jobs', '*/15 * * * *', 'select public.run_due_admin_jobs()');
