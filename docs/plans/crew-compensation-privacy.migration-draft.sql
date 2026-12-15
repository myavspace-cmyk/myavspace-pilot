-- Crew compensation and private roster privacy (migration 0b). EXECUTABLE DRAFT, not applied anywhere real.
-- Owner approval #12 7723731707, items 1 and 2:
--   * crew pay: admins, labor coordinators and SEPARATELY AUTHORIZED payroll personnel only; technicians see their own pay;
--   * private roster notes: admins and labor coordinators only, a permission separate from payroll.
-- "Labor coordinator" is the existing rule, handles_crew(): in a production company an admin or a labor-department
-- member; in a labor company every member (labor-company members are its office staff). Unchanged here.
-- Ships in the same release window as migration 0 (#62), after it; independent of it. Apply with
--   psql -v ON_ERROR_STOP=1 -f <this file>     (one transaction; the preflight aborts it before any change)
-- Recovery is forward-fix only: restoring the old reads would re-open the disclosure.
begin;

-- 0. PREFLIGHT. Hashes read from production 2026-12-15 (read-only); identical to the local full schema.
do $pre$
declare v_bad text;
begin
  select string_agg(x.sig, ', ') into v_bad from (values
    ('labor_crew(uuid)', '7ab270b7d1338f0af6380c64ffd2a9d4'),
    ('crew_invoice_senders(uuid)', '7064d1c453671bec55772b115feb66c8'),
    ('handles_crew(uuid)', '233020203ef1f204104fda2be20cc6af'),
    ('is_labor_coordinator(uuid)', 'd7e0dd832f2c8a63630c970c0f0e690a')) x(sig, h)
  where to_regprocedure('public.' || x.sig) is null or md5(pg_get_functiondef(to_regprocedure('public.' || x.sig))) <> x.h;
  if v_bad is not null then raise exception 'PREFLIGHT: functions changed since this draft: %', v_bad; end if;
  select string_agg(x.n, ', ') into v_bad from (values
    ('roster_select', '7aab59d61598131e0f270918322b30d8'), ('offer_pay_select', '8445ab187ba1b4672c959a054b72a829'),
    ('crew_invoices_select', 'e4724c5039b2bd131e622dc8ff4dfda2'), ('labor_bill_rates_select', 'b5ddacad4dbc64251860d8a7fb9b8a18')) x(n, h)
  where not exists (select 1 from pg_policy p where p.polname = x.n
     and md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) = x.h);
  if v_bad is not null then raise exception 'PREFLIGHT: policies changed since this draft: %', v_bad; end if;
  if (select string_agg(column_name::text, ',' order by column_name) from information_schema.column_privileges
      where table_schema = 'public' and table_name = 'labor_roster' and grantee = 'authenticated' and privilege_type = 'SELECT')
     is distinct from 'added_at,default_rate,labor_org,rate_unit,staff,user_id' then
    raise exception 'PREFLIGHT: labor_roster column grants changed since this draft';
  end if;
  if to_regclass('public.payroll_access_grants') is not null then raise exception 'PREFLIGHT: already applied'; end if;
end $pre$;

-- 1. Payroll authorization: its own table and log, separate from roster-note permission and from client finance.
create table public.payroll_access_grants (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid not null default auth.uid(),
  reason text not null check (length(reason) between 1 and 500),
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id));
alter table public.payroll_access_grants enable row level security;
revoke all on public.payroll_access_grants from anon, authenticated;
grant select on public.payroll_access_grants to authenticated;
create policy payroll_access_grants_select on public.payroll_access_grants for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_admin(org_id));

create table public.payroll_access_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted boolean not null,
  actor uuid not null default auth.uid(),
  reason text check (reason is null or length(reason) <= 500),
  at timestamptz not null default now());
alter table public.payroll_access_log enable row level security;
revoke all on public.payroll_access_log from anon, authenticated;
grant select on public.payroll_access_log to authenticated;
create policy payroll_access_log_select on public.payroll_access_log for select to authenticated using (public.is_org_admin(org_id));

-- Admin-only, reason required, never oneself, only for current members. Revoking deletes the grant at once.
create or replace function public.set_payroll_access(p_org uuid, p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change payroll access'; end if;
  if p_user = auth.uid() then raise exception 'You can''t change your own payroll access'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  if p_on then
    if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user) then
      raise exception 'That person isn''t on your team'; end if;
    insert into public.payroll_access_grants (org_id, user_id, reason) values (p_org, p_user, left(trim(p_reason), 500))
      on conflict (org_id, user_id) do update set reason = excluded.reason, granted_by = auth.uid(), granted_at = now();
  else
    delete from public.payroll_access_grants where org_id = p_org and user_id = p_user;
    if not found then raise exception 'This person has no payroll access to remove'; end if;
  end if;
  insert into public.payroll_access_log (org_id, user_id, granted, reason) values (p_org, p_user, p_on, left(trim(p_reason), 500));
end $$;
revoke execute on function public.set_payroll_access(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.set_payroll_access(uuid, uuid, boolean, text) to authenticated;

-- Pay: coordinators, or a payroll grant held by a CURRENT member (leaving the company ends it even if the row lingers).
create or replace function public.sees_crew_pay(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.handles_crew(p_org)
      or exists (select 1 from public.payroll_access_grants g join public.memberships m on m.org_id = g.org_id and m.user_id = g.user_id
                 where g.org_id = p_org and g.user_id = (select auth.uid()))
$$;
-- Private notes: coordinators only. A payroll grant does NOT open notes.
create or replace function public.sees_roster_notes(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select public.handles_crew(p_org) $$;
revoke execute on function public.sees_crew_pay(uuid), public.sees_roster_notes(uuid) from public, anon;
grant execute on function public.sees_crew_pay(uuid), public.sees_roster_notes(uuid) to authenticated;

-- 2. Roster: rate columns no longer readable from the table by anyone; reads go through the functions below.
revoke select (default_rate, rate_unit) on public.labor_roster from authenticated;

create or replace function public.labor_crew(p_labor_org uuid)
 returns table(user_id uuid, full_name text, email text, phone text, role_title text, city text, skills text[], bio text,
               default_rate numeric, rate_unit text, notes text, upcoming integer, confirmed_total integer)
 language plpgsql stable security definer set search_path to '' as $function$
declare v_pay boolean := public.sees_crew_pay(p_labor_org); v_notes boolean := public.sees_roster_notes(p_labor_org);
begin
  if not public.is_member(p_labor_org) then raise exception 'Not found'; end if;
  return query
    select p.id, p.full_name, p.email, p.phone, p.role_title, p.city, p.skills, p.bio,
      case when v_pay or r.user_id = auth.uid() then r.default_rate end,
      case when v_pay or r.user_id = auth.uid() then r.rate_unit end,
      case when v_notes then r.notes end,
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed' and s.work_date >= current_date),
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed')
    from public.labor_roster r join public.profiles p on p.id = r.user_id
    where r.labor_org = p_labor_org
    order by p.full_name;
end $function$;

-- Own compensation: every roster member reads their own default rate for each company (never notes).
create or replace function public.my_roster_terms() returns table(labor_org uuid, company text, default_rate numeric, rate_unit text)
language sql stable security definer set search_path = '' as $$
  select r.labor_org, o.name, r.default_rate, r.rate_unit from public.labor_roster r join public.orgs o on o.id = r.labor_org
  where r.user_id = (select auth.uid()) order by o.name
$$;
revoke execute on function public.my_roster_terms() from public, anon;
grant execute on function public.my_roster_terms() to authenticated;

-- 3. Booking pay: unchanged for the freelancer and for outside labor companies; in-house adds the payroll grant.
alter policy offer_pay_select on public.offer_pay using (exists (
  select 1 from public.offers o join public.staffing_requests s on s.id = o.request_id join public.events e on e.id = o.event_id
  where o.id = offer_pay.offer_id and (
    o.freelancer_id = (select auth.uid())
    or (s.labor_org <> e.production_org and public.is_member(s.labor_org)
        and exists (select 1 from public.memberships m where m.org_id = s.labor_org and m.user_id = o.sent_by))
    or (s.labor_org = e.production_org and public.sees_crew_pay(s.labor_org)))));

-- 4. Crew invoices: the sender, coordinators, payroll (read only: recording payment stays with coordinators).
alter policy crew_invoices_select on public.crew_invoices
  using (user_id = (select auth.uid()) or public.sees_crew_pay(labor_org));
create or replace function public.crew_invoice_senders(p_org uuid) returns table(user_id uuid, full_name text)
language sql stable security definer set search_path to '' as $function$
  select distinct p.id, p.full_name from public.crew_invoices i join public.profiles p on p.id = i.user_id
  where i.labor_org = p_org and public.sees_crew_pay(p_org);
$function$;

-- 5. Labor bill rates (what a labor company charges clients): coordinators only, no longer every member. Identical for
--    labor companies (every member is a coordinator); closes in-house-tech access if a production company sets rates.
alter policy labor_bill_rates_select on public.labor_bill_rates using (public.handles_crew(labor_org));

commit;
