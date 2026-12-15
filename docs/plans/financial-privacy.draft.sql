-- DRAFT ONLY: NOT A MIGRATION. Financial privacy correction (owner decision 1, #12 7722109781): in-house technicians
-- don't see or change CLIENT financial records unless separately authorized (and then read-only). Separate security fix,
-- reviewed and applied before the six migrations. Verified against stub tables in a throwaway local Postgres 16 (RLS as
-- the authenticated role, dual-role accounts), never the project database.
--
-- Gap today: an in-house tech is a production-company member, so event_role() = 'production' and they can
--   read  quotes (drafts too), quote_revisions, change_revisions (prices), invoices, event_money(), quote_requests;
--   write save_quote, save_invoice, set_invoice_status, propose_change, add_change_position, respond_quote_request.
-- "In-house tech" = public.is_inhouse_tech(org): staff on the company's labor roster who are not admins or in the labor
-- department. Admins, office staff, warehouse and labor coordinators are unchanged.

-- 1. Separate authorization (read-only), granted by a company admin, logged.
alter table public.memberships add column finance_access boolean not null default false;
create table public.finance_access_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null, granted boolean not null, actor uuid not null default auth.uid(),
  reason text check (length(reason) <= 500), at timestamptz not null default now());
alter table public.finance_access_log enable row level security;
create policy finance_access_log_read on public.finance_access_log for select to authenticated using (public.is_org_admin(org_id));
revoke insert, update, delete, truncate on public.finance_access_log from anon, authenticated;

create or replace function public.set_finance_access(p_org uuid, p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change this'; end if;
  if p_on and coalesce(trim(p_reason), '') = '' then raise exception 'Say why this person needs to see client pricing'; end if;
  update public.memberships set finance_access = p_on where org_id = p_org and user_id = p_user;
  if not found then raise exception 'Not a member of this company'; end if;
  insert into public.finance_access_log (org_id, user_id, granted, reason) values (p_org, p_user, p_on, nullif(left(trim(p_reason), 500), ''));
end $$;
revoke execute on function public.set_finance_access(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.set_finance_access(uuid, uuid, boolean, text) to authenticated;

-- 2. One rule for reads, one for writes.
create or replace function public.sees_client_finance(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case public.event_role(p_event)
    when 'planner' then true
    when 'production' then not public.is_inhouse_tech(e.production_org)
      or exists (select 1 from public.memberships m where m.org_id = e.production_org and m.user_id = (select auth.uid()) and m.finance_access)
    else false end
  from public.events e where e.id = p_event $$;
create or replace function public.writes_client_finance(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.event_role(p_event) = 'production' and not public.is_inhouse_tech(e.production_org)
  from public.events e where e.id = p_event $$;
revoke execute on function public.sees_client_finance(uuid), public.writes_client_finance(uuid) from public, anon;
grant execute on function public.sees_client_finance(uuid), public.writes_client_finance(uuid) to authenticated;

-- 3. RLS: same audiences as today, minus in-house techs (unless authorized). Planners keep "no drafts".
alter policy quotes_select on public.quotes using (
  (public.event_role(event_id) = 'production' and public.sees_client_finance(event_id))
  or (public.event_role(event_id) = 'planner' and status <> 'draft'));
alter policy quote_revisions_select on public.quote_revisions using (public.sees_client_finance(event_id));
alter policy invoices_select on public.invoices using (
  (public.event_role(event_id) = 'production' and public.sees_client_finance(event_id))
  or (public.event_role(event_id) = 'planner' and status <> 'draft'));
alter policy change_revisions_select on public.change_revisions using (public.sees_client_finance(event_id));
-- change_requests (title, details, status; no prices) stay readable by production members, so crew see what changed.
alter policy quote_requests_select on public.quote_requests using (
  (public.is_member(production_org) and not public.is_inhouse_tech(production_org)) or public.brief_is_mine(brief_id));

-- 4. RPCs (each keeps every existing check; one line changes or is added):
--   event_money(p_event):          'Not found' unless public.sees_client_finance(p_event)
--   save_quote, save_invoice:      'Only the production company can write ...' unless public.writes_client_finance(p_event)
--   set_invoice_status:            same, on i.event_id
--   propose_change, add_change_position: same, on c.event_id
--   respond_quote_request:         add "and not public.is_inhouse_tech(r.production_org)" to the member check
--   approve_quote(_rev), request_quote_changes, respond_change: planner-only today; unchanged
-- 5. Notifications: quote_* / change_* / invoice notifications to the production company skip in-house techs
--   (notify_org gains an optional p_skip_inhouse_tech boolean; the three triggers pass true). Titles carry no amounts today,
--   but the links lead to financial pages.

-- Existing data: memberships.finance_access defaults to false, so no in-house tech is authorized until an admin grants it.
-- Pilot (read-only lookup at review time): count of in-house techs = rows in labor_roster with staff = true.

-- ROLLBACK: restore the five policies from 20261130231136 / 20261201020045 / 20261201014840 / 20261201034941; restore the
-- six RPCs; drop functions sees_client_finance, writes_client_finance, set_finance_access; drop table finance_access_log;
-- drop column memberships.finance_access. Rolling back re-opens the gap: only with owner approval.
