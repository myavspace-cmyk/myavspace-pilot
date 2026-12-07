-- Sign-ups / account administration (Kevin, Dec 7). MyAVSpace admins see every account sorted into Freelancers,
-- Production Companies, Labor Providers, Internal Staff and Event Planners, and control, independently:
--   approval (approved / pending / rejected; new accounts are approved automatically unless auto-approve is off),
--   blocked (on/off), suspended (until a date, or reactivated), and the membership plan (the existing sandbox_plans
--   and plan catalog; billing stays off). An account that is blocked, suspended, pending or rejected cannot sign in:
--   auth.users.banned_until is kept in step, and the app also turns away a session that was already open.
-- Every write is an admin-only definer function; admins cannot lock themselves out.

create table public.account_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  approval text not null default 'approved' check (approval in ('approved','pending','rejected')),
  approval_note text, approval_at timestamptz, approval_by uuid references auth.users(id) on delete set null,
  blocked boolean not null default false,
  blocked_reason text, blocked_at timestamptz, blocked_by uuid references auth.users(id) on delete set null,
  suspended_until timestamptz,
  suspend_reason text, suspended_at timestamptz, suspended_by uuid references auth.users(id) on delete set null,
  internal_staff boolean not null default false,
  admin_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.account_controls enable row level security;
create policy account_controls_select on public.account_controls for select to authenticated using (user_id = (select auth.uid()) or public.is_pilot_admin());
revoke all on public.account_controls from anon, authenticated, public;
grant select on public.account_controls to authenticated;

-- Membership: expiration date and an "expired" status alongside trial / active / canceled.
alter table public.sandbox_plans add column if not exists expires_on date;
alter table public.sandbox_plans drop constraint if exists sandbox_plans_status_check;
alter table public.sandbox_plans add constraint sandbox_plans_status_check check (status in ('trial','active','canceled','expired'));

insert into public.pilot_settings (key, value) select 'auto_approve', 'true' where not exists (select 1 from public.pilot_settings where key = 'auto_approve');

-- Keep the sign-in ban in step with the controls.
create or replace function public.account_sync_ban() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update auth.users set banned_until = case
      when new.blocked or new.approval <> 'approved' then 'infinity'::timestamptz
      when new.suspended_until is not null and new.suspended_until > now() then new.suspended_until
      else null end
  where id = new.user_id;
  return new;
end $$;
create trigger account_controls_sync after insert or update on public.account_controls for each row execute function public.account_sync_ban();

-- New accounts: approved automatically, or pending when auto-approve is off.
create or replace function public.account_controls_for_new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.account_controls (user_id, approval)
  values (new.id, case when coalesce((select value from public.pilot_settings where key = 'auto_approve'), 'true') = 'false'
                        and not exists (select 1 from public.pilot_admins where user_id = new.id) then 'pending' else 'approved' end)
  on conflict do nothing;
  return new;
end $$;
create trigger profiles_account_controls after insert on public.profiles for each row execute function public.account_controls_for_new_profile();

-- Every existing account starts approved and active.
insert into public.account_controls (user_id) select p.id from public.profiles p join auth.users u on u.id = p.id on conflict do nothing;

-- The signed-in person's own state (the app checks it on every page).
create or replace function public.my_account_state()
returns table (approval text, blocked boolean, suspended_until timestamptz, reason text)
language sql stable security definer set search_path = '' as $$
  select coalesce(c.approval, 'approved'), coalesce(c.blocked, false), case when c.suspended_until > now() then c.suspended_until end,
    case when c.blocked then c.blocked_reason when c.suspended_until > now() then c.suspend_reason when c.approval = 'rejected' then c.approval_note end
  from (select auth.uid() as id) me left join public.account_controls c on c.user_id = me.id
  where auth.uid() is not null;
$$;

-- Plan catalog, the same one choose_sandbox_plan() and src/lib/plans.ts use.
create or replace function public.plan_catalog()
returns table (code text, acct text, name text, price numeric, trial int)
language sql immutable set search_path = '' as $$
  select * from (values
    ('free_basic','free','Basic',0::numeric,0), ('free_pro','free','Pro',9.99,0),
    ('co_pct','production','Pay as you do business',0,0), ('co_flat','production','Flat monthly',300,0),
    ('lab_pct','labor','Pay as you do business',0,0), ('lab_flat','labor','Flat monthly',150,0),
    ('pl_basic','planner','Event Planner Basic',0,0), ('pl_std','planner','Event Planner Pro',29.95,3)
  ) as pl(code, acct, name, price, trial);
$$;

-- ---------- MyAVSpace admin ----------
create or replace function public.admin_accounts()
returns table (user_id uuid, full_name text, email text, phone text, city text, role_title text, registered_at timestamptz, last_sign_in_at timestamptz,
  category text, org_id uuid, org_name text, org_kind text, org_role text, is_admin boolean, internal_staff boolean,
  approval text, approval_note text, blocked boolean, blocked_reason text, suspended_until timestamptz, suspend_reason text, admin_note text,
  payer uuid, payer_kind text, plan text, plan_status text, started_on date, renews_on date, trial_ends date, expires_on date)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query
  with m as (
    select distinct on (x.user_id) x.user_id, x.org_id, x.role, o.name, o.kind::text as kind
    from public.memberships x join public.orgs o on o.id = x.org_id
    order by x.user_id, case o.kind::text when 'production' then 1 when 'labor' then 2 when 'planner' then 3 else 4 end, o.name)
  select p.id, p.full_name, coalesce(p.email, u.email::text), p.phone, p.city, p.role_title, u.created_at, u.last_sign_in_at,
    case when a.user_id is not null or coalesce(c.internal_staff, false) then 'internal'
         when m.kind = 'production' then 'production' when m.kind = 'labor' then 'labor' when m.kind = 'planner' then 'planner' else 'freelancer' end,
    m.org_id, m.name, m.kind, m.role, a.user_id is not null, coalesce(c.internal_staff, false),
    coalesce(c.approval, 'approved'), c.approval_note, coalesce(c.blocked, false), c.blocked_reason,
    case when c.suspended_until > now() then c.suspended_until end, c.suspend_reason, c.admin_note,
    coalesce(m.org_id, p.id), case when m.org_id is null then 'user' else 'org' end,
    sp.plan, sp.status, sp.started_on, sp.renews_on, sp.trial_ends, sp.expires_on
  from public.profiles p join auth.users u on u.id = p.id
  left join m on m.user_id = p.id
  left join public.pilot_admins a on a.user_id = p.id
  left join public.account_controls c on c.user_id = p.id
  left join public.sandbox_plans sp on sp.payer = coalesce(m.org_id, p.id)
  order by u.created_at desc;
end $$;

create or replace function public.admin_account_guard(p_user uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if p_user = auth.uid() then raise exception 'You can''t change access to your own admin account'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Account not found'; end if;
end $$;

create or replace function public.admin_account_approval(p_user uuid, p_approval text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_account_guard(p_user);
  if p_approval not in ('approved','pending','rejected') then raise exception 'Choose approved, pending or rejected'; end if;
  insert into public.account_controls (user_id) values (p_user) on conflict do nothing;
  update public.account_controls set approval = p_approval, approval_note = nullif(left(trim(p_note), 400), ''), approval_at = now(), approval_by = auth.uid(), updated_at = now() where user_id = p_user;
end $$;

create or replace function public.admin_account_block(p_user uuid, p_blocked boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_account_guard(p_user);
  insert into public.account_controls (user_id) values (p_user) on conflict do nothing;
  update public.account_controls set blocked = coalesce(p_blocked, false),
    blocked_reason = case when p_blocked then nullif(left(trim(p_reason), 400), '') end,
    blocked_at = case when p_blocked then now() end, blocked_by = auth.uid(), updated_at = now() where user_id = p_user;
end $$;

-- p_until null = reactivate
create or replace function public.admin_account_suspend(p_user uuid, p_until timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_account_guard(p_user);
  if p_until is not null and p_until <= now() then raise exception 'Pick a suspension end date in the future'; end if;
  insert into public.account_controls (user_id) values (p_user) on conflict do nothing;
  update public.account_controls set suspended_until = p_until,
    suspend_reason = case when p_until is not null then nullif(left(trim(p_reason), 400), '') end,
    suspended_at = case when p_until is not null then now() end, suspended_by = auth.uid(), updated_at = now() where user_id = p_user;
end $$;

create or replace function public.admin_account_update(p_user uuid, p_full_name text, p_phone text, p_city text, p_role_title text,
  p_internal_staff boolean, p_admin_note text, p_org_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  perform public.admin_require();
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'Enter the full name'; end if;
  update public.profiles set full_name = left(trim(p_full_name), 120), phone = nullif(left(trim(p_phone), 40), ''), city = nullif(left(trim(p_city), 120), ''),
    role_title = nullif(left(trim(p_role_title), 120), '') where id = p_user;
  if not found then raise exception 'Account not found'; end if;
  insert into public.account_controls (user_id) values (p_user) on conflict do nothing;
  update public.account_controls set internal_staff = coalesce(p_internal_staff, false), admin_note = nullif(left(trim(p_admin_note), 1000), ''), updated_at = now() where user_id = p_user;
  if coalesce(trim(p_org_name), '') <> '' then
    select x.org_id into v_org from public.memberships x where x.user_id = p_user and x.role = 'admin' order by x.org_id limit 1;
    if v_org is not null then
      if exists (select 1 from public.orgs o where lower(trim(o.name)) = lower(trim(p_org_name)) and o.id <> v_org) then raise exception 'Another company already has that name'; end if;
      update public.orgs set name = left(trim(p_org_name), 160) where id = v_org;
    end if;
  end if;
end $$;

-- Change a company's or freelancer's plan. p_plan 'none' removes the plan. Billing stays off: nothing is charged.
create or replace function public.admin_set_plan(p_payer uuid, p_plan text, p_status text, p_renews_on date, p_trial_ends date, p_expires_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_pk text; v_name text;
begin
  perform public.admin_require();
  select o.kind::text into v_kind from public.orgs o where o.id = p_payer;
  if v_kind is not null then v_pk := 'org';
  elsif exists (select 1 from public.profiles where id = p_payer) then v_pk := 'user'; v_kind := 'free';
  else raise exception 'Account not found'; end if;
  if p_plan = 'none' then delete from public.sandbox_plans where payer = p_payer; return; end if;
  select c.name into v_name from public.plan_catalog() c where c.code = p_plan and c.acct = v_kind;
  if v_name is null then raise exception 'That plan isn''t offered for this kind of account'; end if;
  if p_status not in ('trial','active','canceled','expired') then raise exception 'Choose a subscription status'; end if;
  if p_status = 'trial' and p_trial_ends is null then raise exception 'Set when the trial ends'; end if;
  insert into public.sandbox_plans as sp (payer, payer_kind, plan, status, started_on, renews_on, trial_ends, expires_on, changed_by, updated_at)
  values (p_payer, v_pk, p_plan, p_status, public.pilot_today(), p_renews_on, p_trial_ends, p_expires_on, auth.uid(), now())
  on conflict on constraint sandbox_plans_pkey do update set plan = excluded.plan, payer_kind = excluded.payer_kind, status = excluded.status,
    started_on = case when sp.plan = excluded.plan then sp.started_on else excluded.started_on end,
    renews_on = excluded.renews_on, trial_ends = excluded.trial_ends, expires_on = excluded.expires_on, changed_by = auth.uid(), updated_at = now();
end $$;

create or replace function public.admin_set_auto_approve(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.pilot_settings set value = case when coalesce(p_on, true) then 'true' else 'false' end where key = 'auto_approve';
  if not found then insert into public.pilot_settings (key, value) values ('auto_approve', case when coalesce(p_on, true) then 'true' else 'false' end); end if;
end $$;

revoke all on function public.account_sync_ban(), public.account_controls_for_new_profile(), public.admin_account_guard(uuid) from public, anon, authenticated;
revoke all on function public.my_account_state(), public.plan_catalog(), public.admin_accounts(), public.admin_account_approval(uuid, text, text),
  public.admin_account_block(uuid, boolean, text), public.admin_account_suspend(uuid, timestamptz, text),
  public.admin_account_update(uuid, text, text, text, text, boolean, text, text), public.admin_set_plan(uuid, text, text, date, date, date),
  public.admin_set_auto_approve(boolean) from public, anon;
grant execute on function public.my_account_state(), public.plan_catalog(), public.admin_accounts(), public.admin_account_approval(uuid, text, text),
  public.admin_account_block(uuid, boolean, text), public.admin_account_suspend(uuid, timestamptz, text),
  public.admin_account_update(uuid, text, text, text, text, boolean, text, text), public.admin_set_plan(uuid, text, text, date, date, date),
  public.admin_set_auto_approve(boolean) to authenticated;
