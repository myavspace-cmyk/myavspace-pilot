-- Crew compensation and private roster privacy (migration 0b). EXECUTABLE DRAFT, not applied anywhere real.
-- Owner approval #12 7723731707, items 1 and 2:
--   * crew pay: admins, labor coordinators and SEPARATELY AUTHORIZED payroll personnel only; technicians see their own pay;
--   * private roster notes: admins and labor coordinators only, a permission separate from payroll.
-- ONE RULE FOR BOTH COMPANY KINDS (owner, #12: consistent compensation privacy across production and labor companies):
-- crew pay and private notes follow is_labor_coordinator() = company admin or a member of its labor department, in
-- production AND labor companies, plus (pay only) a payroll grant. Labor companies gain the labor department setting:
-- existing labor-company members are backfilled into it and new ones join in it, so nobody loses access today, and an
-- admin can now take someone out of it (e.g. a sales assistant) to remove crew pay and notes. Crew BOOKING permissions
-- (handles_crew, staffing, offers) are not changed by this file.
-- Ships in the same release window as migration 0 (#62), strictly after it (the preflight refuses otherwise). Apply with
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
    ('is_labor_coordinator(uuid)', 'd7e0dd832f2c8a63630c970c0f0e690a'),
    ('set_member_department(uuid,uuid,text)', 'a15eab5cf33f55df819f70a19629c5da'),
    ('set_crew_invoice(uuid,text,text)', '7619ffb7f4f97ed759a2fe2f14c43130'),
    ('create_crew_invoice(uuid[],text)', '9dfcaa1e5dc3e80e59c0a22c3e5f0c68')) x(sig, h)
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
  -- Strict order (director, #12 2026-12-15): migration 0 must already be applied, exactly as reviewed. These three
  -- hashes are the functions migration 0 creates, read after applying it on the full schema.
  if to_regclass('public.finance_access_grants') is null or to_regclass('public.finance_access_log') is null then
    raise exception 'PREFLIGHT: apply migration 0 (financial-privacy) first';
  end if;
  select string_agg(x.sig, ', ') into v_bad from (values
    ('sees_client_finance(uuid)', 'a2b17b4e9ffbe8a5244291f3405c18e7'),
    ('writes_client_finance(uuid)', 'edafa1c64b3b10a92e4242d18ea533f6'),
    ('set_finance_access(uuid,uuid,boolean,text)', 'eae88eb916085347eba571ead7d453d6')) x(sig, h)
  where to_regprocedure('public.' || x.sig) is null or md5(pg_get_functiondef(to_regprocedure('public.' || x.sig))) <> x.h;
  if v_bad is not null then raise exception 'PREFLIGHT: migration 0 is not the reviewed version: %', v_bad; end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.memberships'::regclass and not tgisinternal
             and tgname <> 'account_approval_on_membership') then
    raise exception 'PREFLIGHT: memberships triggers changed since this draft';
  end if;
end $pre$;

-- 0.5 Labor department for labor companies too (same meaning as in production companies: books and pays crew).
create or replace function public.set_member_department(p_org uuid, p_user uuid, p_department text) returns void
language plpgsql security definer set search_path to '' as $function$
declare k text;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can set departments'; end if;
  if nullif(p_department, '') is not null and p_department not in ('labor','warehouse') then raise exception 'Unknown department'; end if;
  select o.kind::text into k from public.orgs o where o.id = p_org;
  if nullif(p_department, '') is not null and not (k = 'production' or (k = 'labor' and p_department = 'labor')) then
    raise exception 'That department isn''t available for this company';
  end if;
  update public.memberships set department = nullif(p_department, '') where org_id = p_org and user_id = p_user;
  if not found then raise exception 'That person is not in your company'; end if;
end $function$;

-- Backfill: every current non-admin labor-company member keeps crew pay and notes (pilot: 0 such members today).
update public.memberships m set department = 'labor'
  from public.orgs o where o.id = m.org_id and o.kind = 'labor' and m.role <> 'admin' and m.department is null;

-- New labor-company members join in the labor department (today's behaviour); an admin can take them out later.
create or replace function public.trg_membership_labor_default() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.department is null and exists (select 1 from public.orgs o where o.id = new.org_id and o.kind = 'labor') then
    new.department := 'labor';
  end if;
  return new;
end $$;
revoke execute on function public.trg_membership_labor_default() from public, anon, authenticated;
create trigger membership_labor_default before insert on public.memberships
  for each row execute function public.trg_membership_labor_default();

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
  select public.is_labor_coordinator(p_org)
      or exists (select 1 from public.payroll_access_grants g join public.memberships m on m.org_id = g.org_id and m.user_id = g.user_id
                 where g.org_id = p_org and g.user_id = (select auth.uid()))
$$;
-- Private notes: coordinators only. A payroll grant does NOT open notes.
create or replace function public.sees_roster_notes(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select public.is_labor_coordinator(p_org) $$;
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

-- 3. Booking pay: the freelancer; the company that booked them, by the same rule in both kinds of company.
alter policy offer_pay_select on public.offer_pay using (exists (
  select 1 from public.offers o join public.staffing_requests s on s.id = o.request_id join public.events e on e.id = o.event_id
  where o.id = offer_pay.offer_id and (
    o.freelancer_id = (select auth.uid())
    or (s.labor_org <> e.production_org and public.sees_crew_pay(s.labor_org)
        and exists (select 1 from public.memberships m where m.org_id = s.labor_org and m.user_id = o.sent_by))
    or (s.labor_org = e.production_org and public.sees_crew_pay(s.labor_org)))));

-- 4. Crew invoices: the sender, coordinators, payroll (read only: recording payment stays with coordinators). Recording
--    payment and the invoice notice now follow the coordinator rule in labor companies too (below).
alter policy crew_invoices_select on public.crew_invoices
  using (user_id = (select auth.uid()) or public.sees_crew_pay(labor_org));
create or replace function public.crew_invoice_senders(p_org uuid) returns table(user_id uuid, full_name text)
language sql stable security definer set search_path to '' as $function$
  select distinct p.id, p.full_name from public.crew_invoices i join public.profiles p on p.id = i.user_id
  where i.labor_org = p_org and public.sees_crew_pay(p_org);
$function$;

create or replace function public.set_crew_invoice(p_invoice uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path to '' as $function$
declare i public.crew_invoices;
begin
  select * into i from public.crew_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice not found'; end if;
  if p_status = 'paid' then
    if not public.is_labor_coordinator(i.labor_org) then raise exception 'Only the labor company can record payment'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be marked paid'; end if;
    update public.crew_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(p_note), 200), '') where id = p_invoice;
    perform public.notify_user(i.user_id, null, 'crew_paid', i.number || ' was recorded as paid', '/invoices');
  elsif p_status = 'void' then
    if i.user_id <> auth.uid() then raise exception 'Only the sender can void this invoice'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be voided'; end if;
    update public.crew_invoices set status = 'void' where id = p_invoice;
  else raise exception 'Unknown status'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.create_crew_invoice(p_offers uuid[], p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare org uuid; n int; orgs int; iid uuid; ln jsonb; tot numeric;
begin
  p_offers := array(select distinct unnest(p_offers));
  if coalesce(array_length(p_offers, 1), 0) = 0 then raise exception 'Pick the shifts to bill'; end if;
  select count(*), count(distinct b.labor_org), min(b.labor_org::text)::uuid into n, orgs, org from public.billable_hours() b where b.offer_id = any(p_offers);
  if n = 0 then raise exception 'Those shifts are not ready to bill'; end if;
  if orgs > 1 then raise exception 'Bill one labor company per invoice'; end if;
  if n <> array_length(p_offers, 1) then raise exception 'Some shifts are already billed or not approved'; end if;
  select jsonb_agg(jsonb_build_object('label', b.event_name || ' · ' || b.job_position || ' · ' || to_char(b.work_date, 'Mon DD'), 'qty', b.hours, 'rate', b.rate) order by b.work_date), sum(b.amount)
    into ln, tot from public.billable_hours() b where b.offer_id = any(p_offers);
  insert into public.crew_invoices (user_id, labor_org, lines, total, notes) values (auth.uid(), org, ln, tot, nullif(left(trim(p_notes), 1000), '')) returning id into iid;
  insert into public.crew_invoice_items (offer_id, invoice_id) select unnest(p_offers), iid
    on conflict (offer_id) do update set invoice_id = excluded.invoice_id;
  -- The amount goes only to people who see crew pay: coordinators, in both kinds of company.
  perform public.notify_coordinators(org, null, 'crew_invoice', coalesce((select full_name from public.profiles where id = auth.uid()), 'Crew') || ' sent an invoice for $' || to_char(tot, 'FM999,990.00'), '/billing');
  return iid;
end $function$;

-- 5. Labor bill rates (what a labor company charges clients): coordinators only, no longer every member.
alter policy labor_bill_rates_select on public.labor_bill_rates using (public.is_labor_coordinator(labor_org));

commit;
