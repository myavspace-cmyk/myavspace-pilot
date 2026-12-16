-- Financial privacy correction (migration 0). EXECUTABLE DRAFT for review: not applied anywhere but a throwaway local
-- Postgres built from every repository migration (full application schema; see db-migration-review.md "Full-schema
-- verification"). Owner decision 1 (#12 7722109781). Generated from the current function bodies with only the access
-- checks changed. Apply as ONE transaction, together with the app gates in PR #62 (release plan: financial-privacy-fix.md).

-- Apply with: psql -v ON_ERROR_STOP=1 -f <this file>. Everything below runs in ONE transaction; the preflight aborts it
-- before any change if production differs from what this draft was generated against.
begin;

-- 0. PREFLIGHT. Expected hashes = local full schema AND pilot/production, both read 2026-12-14 (they match).
do $pre$
declare
  v_bad text;
begin
  select string_agg(x.sig, ', ') into v_bad from (values
    ('action_items()', '1163f9f4ae122726888d014dd785e4b9'),
    ('add_change_position(uuid,text,date,time without time zone,numeric,integer)', 'faf1ffe95dc7dc1db3c5ae1dfd744d28'),
    ('event_money(uuid)', 'd106fbae6279f35703adef1fae461dec'),
    ('notify_org(uuid,uuid,text,text,text)', 'c786ab34813745a4ebf86e651de82bce'),
    ('propose_change(uuid,jsonb,numeric,text,text,text)', 'ab01dfa439d2cc18018666ca41c5c016'),
    ('respond_quote_request(uuid,numeric,text,boolean,text)', '0df2e559e9bdb9bd85b5fde81ae3e999'),
    ('save_invoice(uuid,uuid,text,jsonb,numeric,date,text,boolean)', '4885441d744425360e3764dd68511594'),
    ('save_quote(uuid,uuid,text,jsonb,numeric,date,text,boolean)', 'bdea0af8264e82169bde5699fd0cc8a4'),
    ('set_invoice_status(uuid,text,text)', '4a815b17d845b53763763b4d5150caf8')) x(sig, h)
  where to_regprocedure('public.' || x.sig) is null
     or md5(pg_get_functiondef(to_regprocedure('public.' || x.sig))) <> x.h;
  if v_bad is not null then raise exception 'PREFLIGHT: functions changed since this draft: %', v_bad; end if;

  select string_agg(x.n, ', ') into v_bad from (values
    ('activity_select', '9e76810a408a37560fd0f358dee77b98'), ('change_revisions_select', '56d28e9fc106992527bbea98e712ffee'),
    ('invoices_select', 'e6b51f6cf8631d6bce64db46c401071e'), ('quote_requests_select', '3ebab13aab1edc8a2700d5d808a20c78'),
    ('quote_revisions_select', '56d28e9fc106992527bbea98e712ffee'), ('quotes_select', 'e6b51f6cf8631d6bce64db46c401071e')) x(n, h)
  where not exists (select 1 from pg_policy p where p.polname = x.n
     and md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) = x.h);
  if v_bad is not null then raise exception 'PREFLIGHT: policies changed since this draft: %', v_bad; end if;

  if to_regclass('public.finance_access_grants') is not null or to_regclass('public.finance_access_log') is not null
     or to_regprocedure('public.sees_client_finance(uuid)') is not null then
    raise exception 'PREFLIGHT: already applied (finance_access_* or sees_client_finance exists)';
  end if;
end $pre$;

-- 1. Separate, read-only authorization, in its own table: readable only by the person and their company's admins,
--    writable by no user (memberships has a table-wide SELECT grant, so a column there would be visible to colleagues).
create table public.finance_access_grants (
  org_id uuid not null,
  user_id uuid not null,
  granted_by uuid not null default auth.uid(),
  reason text not null check (length(reason) between 1 and 500),
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id),
  foreign key (org_id, user_id) references public.memberships(org_id, user_id) on delete cascade);
alter table public.finance_access_grants enable row level security;
revoke all on public.finance_access_grants from anon, authenticated;
grant select on public.finance_access_grants to authenticated;
create policy finance_access_grants_select on public.finance_access_grants for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_admin(org_id));

create table public.finance_access_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete no action,
  user_id uuid not null references auth.users(id) on delete no action,
  granted boolean not null,
  actor uuid not null default auth.uid(),
  reason text check (reason is null or length(reason) <= 500),
  at timestamptz not null default now());
-- Keep evidence across membership exits. Parent deletion must respect retained history.
create index finance_access_log_org_idx on public.finance_access_log(org_id);
create index finance_access_log_user_idx on public.finance_access_log(user_id);
create index finance_access_grants_user_idx on public.finance_access_grants(user_id);

-- Only a trusted gateway may supply claims. Never infer an actor from the grant.
create function public.end_finance_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  removed record;
  initiator uuid;
begin
  for removed in
    delete from public.finance_access_grants
    where org_id = old.org_id and user_id = old.user_id returning org_id, user_id
  loop
    initiator := auth.uid();
    if initiator is null or auth.jwt()->>'role' is distinct from 'authenticated'
       or auth.jwt()->>'sub' is distinct from initiator::text
       or not exists (select from auth.users where id = initiator) then
      raise exception 'AUDIT: grant-bearing exit requires a signed-in actor';
    end if;
    insert into public.finance_access_log (org_id, user_id, granted, actor, reason)
    values (removed.org_id, removed.user_id, false, initiator, 'system: membership ended');
    if not found then raise exception 'AUDIT: exit was not recorded'; end if;
  end loop;
  return old;
end $$;
revoke execute on function public.end_finance_access() from public, anon, authenticated, service_role;
create trigger end_finance_access before delete on public.memberships
  for each row execute function public.end_finance_access();

alter table public.finance_access_log enable row level security;
revoke all on public.finance_access_log from anon, authenticated;
grant select on public.finance_access_log to authenticated;
revoke all on public.finance_access_grants, public.finance_access_log from service_role;
grant select on public.finance_access_grants, public.finance_access_log to service_role;
revoke all on sequence public.finance_access_log_id_seq from anon, authenticated, service_role;
create policy finance_access_log_select on public.finance_access_log for select to authenticated using (public.is_org_admin(org_id));

-- Per-recipient check (is_inhouse_tech() only looks at the caller): staff on the roster who aren't admins or labor dept.
create or replace function public.is_inhouse_tech_user(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.labor_roster r where r.labor_org = p_org and r.user_id = p_user and r.staff)
     and not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user and (m.role = 'admin' or m.department = 'labor'))
$$;
revoke execute on function public.is_inhouse_tech_user(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.set_finance_access(p_org uuid, p_user uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  locked record;
  caller uuid := auth.uid();
  authorized boolean := false;
  target_locked boolean := false;
begin
  -- Use only tuples returned by this single locking snapshot. A second lookup
  -- could silently substitute a rejoined membership after waiting for DELETE.
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change this'; end if;
  for locked in
    select m.user_id, m.role from public.memberships m
    where m.org_id = p_org and m.user_id in (caller, p_user)
    order by m.user_id for update
  loop
    if locked.user_id = caller then authorized := locked.role = 'admin'; end if;
    if locked.user_id = p_user then target_locked := true; end if;
  end loop;
  if not authorized then raise exception 'Only a company admin can change this'; end if;
  if p_user = auth.uid() then raise exception 'You can''t change your own access'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for this change'; end if;
  if p_on is null then raise exception 'Specify grant or revoke'; end if;
  if p_on then
    if not target_locked then raise exception 'Not a member of this company'; end if;
    insert into public.finance_access_grants (org_id, user_id, reason)
    values (p_org, p_user, left(trim(p_reason), 500))
    on conflict (org_id, user_id) do update
      set reason = excluded.reason, granted_by = caller, granted_at = now();
    insert into public.finance_access_log (org_id, user_id, granted, actor, reason)
    values (p_org, p_user, true, caller, left(trim(p_reason), 500));
  else
    if not target_locked then raise exception 'This person has no finance access to remove'; end if;
    with removed as (
      delete from public.finance_access_grants where org_id = p_org and user_id = p_user
      returning org_id, user_id
    )
    insert into public.finance_access_log (org_id, user_id, granted, actor, reason)
    select org_id, user_id, false, caller, left(trim(p_reason), 500) from removed;
    if not found then raise exception 'This person has no finance access to remove'; end if;
  end if;
  if not found then raise exception 'AUDIT: grant was not recorded'; end if;
end $$;
revoke execute on function public.set_finance_access(uuid, uuid, boolean, text) from public, anon, service_role;
grant execute on function public.set_finance_access(uuid, uuid, boolean, text) to authenticated;

-- 2. One rule for reading client financials, one for writing. Authorized techs: read only, never write.
create or replace function public.sees_client_finance(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case public.event_role(e.id)
    when 'planner' then true
    when 'production' then not public.is_inhouse_tech(e.production_org)
      or exists (select 1 from public.finance_access_grants g where g.org_id = e.production_org and g.user_id = (select auth.uid()))
    else false end
  from public.events e where e.id = p_event), false)
$$;
create or replace function public.writes_client_finance(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.event_role(e.id) = 'production' and not public.is_inhouse_tech(e.production_org)
  from public.events e where e.id = p_event), false)
$$;
revoke execute on function public.sees_client_finance(uuid), public.writes_client_finance(uuid) from public, anon, service_role;
grant execute on function public.sees_client_finance(uuid), public.writes_client_finance(uuid) to authenticated;

-- 3. RLS. Same audiences as before, minus in-house techs (unless authorized, read-only). Planners keep "no drafts".
alter policy quotes_select on public.quotes using (
  (public.event_role(event_id) = 'production' and public.sees_client_finance(event_id))
  or (public.event_role(event_id) = 'planner' and status <> 'draft'));
alter policy invoices_select on public.invoices using (
  (public.event_role(event_id) = 'production' and public.sees_client_finance(event_id))
  or (public.event_role(event_id) = 'planner' and status <> 'draft'));
alter policy quote_revisions_select on public.quote_revisions using (public.sees_client_finance(event_id));
alter policy change_revisions_select on public.change_revisions using (public.sees_client_finance(event_id));
alter policy quote_requests_select on public.quote_requests using (
  (public.is_member(production_org) and not public.is_inhouse_tech(production_org)) or public.brief_is_mine(brief_id));
-- Activity: quote, invoice and change-pricing entries only for people who see client financials (today they are visible to
-- everyone on the show, including labor companies and crew: titles, invoice numbers and statuses, drafts included).

alter policy activity_select on public.activity using (
  ((can_view_event(event_id) AND ((event_role(event_id) = ANY (ARRAY['planner'::text, 'production'::text])) OR (action <> ALL (ARRAY['staffing_routed'::text, 'staffing_returned'::text, 'offer_sent'::text, 'gig_posted'::text, 'call_changed'::text, 'call_change_accepted'::text, 'crew_unavailable'::text, 'hours_submitted'::text, 'lead_assigned'::text])) OR (actor = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM ((memberships m1
     JOIN memberships m2 ON ((m2.org_id = m1.org_id)))
     JOIN orgs o ON ((o.id = m1.org_id)))
  WHERE ((m1.user_id = ( SELECT auth.uid() AS uid)) AND (m2.user_id = activity.actor) AND (o.kind = 'labor'::org_kind)))))))
  and (not (action like 'quote\_%' or action like 'invoice\_%' or action = 'change_proposed') or public.sees_client_finance(event_id)));

-- 4. RPCs: each keeps every existing check; only the access line changes.

CREATE OR REPLACE FUNCTION public.event_money(p_event uuid)
 RETURNS TABLE(quote_total numeric, changes_total numeric, revised_total numeric, invoiced numeric, paid numeric, balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare qt numeric; ct numeric; inv numeric; pd numeric;
begin
  if not public.sees_client_finance(p_event) then raise exception 'Not found'; end if;
  select coalesce(sum(amount), 0) into qt from public.quotes where event_id = p_event and status = 'approved';
  select coalesce(sum(r.total), 0) into ct from public.change_requests c
    join lateral (select x.total from public.change_revisions x where x.change_id = c.id order by x.rev_no desc limit 1) r on true
    where c.event_id = p_event and c.status = 'approved';
  select coalesce(sum(total) filter (where status in ('sent','paid')), 0), coalesce(sum(total) filter (where status = 'paid'), 0) into inv, pd
    from public.invoices where event_id = p_event;
  return query select qt, ct, qt + ct, inv, pd, qt + ct - pd;
end $function$;

CREATE OR REPLACE FUNCTION public.save_quote(p_event uuid, p_quote uuid, p_title text, p_lines jsonb, p_tax numeric, p_valid date, p_notes text, p_send boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q public.quotes; m record; amt numeric; qid uuid; newrev int;
begin
  if not public.writes_client_finance(p_event) then raise exception 'Only the production company''s office staff can write quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the quote a title'; end if;
  if coalesce(p_tax, 0) < 0 or coalesce(p_tax, 0) > 25 then raise exception 'Tax rate must be between 0 and 25 percent'; end if;
  select * into m from public.money_lines(p_lines);
  amt := round(m.subtotal * (1 + coalesce(p_tax, 0) / 100), 2);
  if p_quote is null then
    if exists (select 1 from public.quotes where event_id = p_event and status = 'approved') then raise exception 'This show already has an approved quote. Use a change request.'; end if;
    insert into public.quotes (event_id, title, amount, status, number, rev, lines, subtotal, tax_rate, valid_until, notes, created_by)
    values (p_event, trim(p_title), amt, case when p_send then 'sent' else 'draft' end, 'Q-' || nextval('public.quote_no_seq'), 1, m.clean, m.subtotal, coalesce(p_tax, 0), p_valid, nullif(trim(p_notes), ''), auth.uid())
    returning id into qid;
    if p_send then
      insert into public.quote_revisions (quote_id, event_id, rev, lines, subtotal, tax_rate, amount, valid_until, notes, created_by)
      values (qid, p_event, 1, m.clean, m.subtotal, coalesce(p_tax, 0), amt, p_valid, nullif(trim(p_notes), ''), auth.uid());
    end if;
    perform public.log_activity(p_event, case when p_send then 'quote_sent' else 'quote_drafted' end, trim(p_title));
    return qid;
  end if;
  select * into q from public.quotes where id = p_quote and event_id = p_event for update;
  if q.id is null then raise exception 'Quote not found'; end if;
  if q.status in ('approved','declined') then raise exception 'This quote is %, so it cannot be edited', q.status; end if;
  newrev := case when q.status = 'draft' then q.rev else q.rev + 1 end;
  update public.quotes set title = trim(p_title), amount = amt, lines = m.clean, subtotal = m.subtotal, tax_rate = coalesce(p_tax, 0),
    valid_until = p_valid, notes = nullif(trim(p_notes), ''), rev = newrev,
    status = case when q.status = 'draft' and not p_send then 'draft' else 'sent' end, change_note = case when q.status = 'draft' and not p_send then change_note end
  where id = p_quote;
  if q.status <> 'draft' or p_send then
    insert into public.quote_revisions (quote_id, event_id, rev, lines, subtotal, tax_rate, amount, valid_until, notes, created_by)
    values (p_quote, p_event, newrev, m.clean, m.subtotal, coalesce(p_tax, 0), amt, p_valid, nullif(trim(p_notes), ''), auth.uid())
    on conflict (quote_id, rev) do update set lines = excluded.lines, subtotal = excluded.subtotal, tax_rate = excluded.tax_rate, amount = excluded.amount,
      valid_until = excluded.valid_until, notes = excluded.notes, created_at = now();
    perform public.log_activity(p_event, 'quote_sent', trim(p_title) || ' rev ' || newrev);
  end if;
  return p_quote;
end $function$;

CREATE OR REPLACE FUNCTION public.save_invoice(p_event uuid, p_invoice uuid, p_kind text, p_lines jsonb, p_tax numeric, p_due date, p_notes text, p_send boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.invoices; m record; iid uuid;
begin
  if not public.writes_client_finance(p_event) then raise exception 'Only the production company''s office staff can write invoices'; end if;
  if not exists (select 1 from public.quotes where event_id = p_event and status = 'approved') then raise exception 'Invoices open after the quote is approved'; end if;
  if p_kind is null or p_kind not in ('deposit','progress','final') then raise exception 'Pick an invoice type'; end if;
  if coalesce(p_tax, 0) < 0 or coalesce(p_tax, 0) > 25 then raise exception 'Tax rate must be between 0 and 25 percent'; end if;
  select * into m from public.money_lines(p_lines);
  if p_invoice is null then
    insert into public.invoices (event_id, kind, lines, subtotal, tax_rate, total, due_date, notes, status, created_by, sent_at)
    values (p_event, p_kind, m.clean, m.subtotal, coalesce(p_tax, 0), round(m.subtotal * (1 + coalesce(p_tax, 0) / 100), 2), p_due, nullif(trim(p_notes), ''),
      case when p_send then 'sent' else 'draft' end, auth.uid(), case when p_send then now() end) returning id into iid;
  else
    select * into i from public.invoices where id = p_invoice and event_id = p_event for update;
    if i.id is null then raise exception 'Invoice not found'; end if;
    if i.status <> 'draft' then raise exception 'Only draft invoices can be edited. Void it and send a new one.'; end if;
    update public.invoices set kind = p_kind, lines = m.clean, subtotal = m.subtotal, tax_rate = coalesce(p_tax, 0),
      total = round(m.subtotal * (1 + coalesce(p_tax, 0) / 100), 2), due_date = p_due, notes = nullif(trim(p_notes), ''),
      status = case when p_send then 'sent' else 'draft' end, sent_at = case when p_send then now() end
    where id = p_invoice;
    iid := p_invoice;
  end if;
  if p_send then perform public.log_activity(p_event, 'invoice_sent', (select number from public.invoices where id = iid)); end if;
  return iid;
end $function$;

CREATE OR REPLACE FUNCTION public.set_invoice_status(p_invoice uuid, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if i.id is null or not public.writes_client_finance(i.event_id) then raise exception 'Only the production company''s office staff can update invoices'; end if;
  if p_status = 'paid' then
    if i.status <> 'sent' then raise exception 'Only sent invoices can be marked paid'; end if;
    update public.invoices set status = 'paid', paid_at = now(), paid_note = nullif(trim(p_note), '') where id = p_invoice;
  elsif p_status = 'void' then
    if i.status not in ('draft','sent') then raise exception 'Paid invoices cannot be voided in the pilot'; end if;
    update public.invoices set status = 'void', voided_at = now() where id = p_invoice;
  else raise exception 'Unknown status';
  end if;
  perform public.log_activity(i.event_id, 'invoice_' || p_status, i.number);
end $function$;

CREATE OR REPLACE FUNCTION public.propose_change(p_change uuid, p_lines jsonb, p_tax numeric, p_crew_need text, p_impact text, p_note text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.change_requests; n int; sub numeric := 0; l jsonb; clean jsonb := '[]'; rid uuid;
begin
  select * into c from public.change_requests where id = p_change for update;
  if c.id is null or not public.writes_client_finance(c.event_id) then raise exception 'Only the production company''s office staff can prepare a change'; end if;
  if c.status in ('approved','declined') then raise exception 'This change is already decided'; end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    if coalesce(trim(l->>'label'), '') <> '' then
      if coalesce((l->>'qty')::numeric, 0) <= 0 or (l->>'rate')::numeric is null then raise exception 'Each line needs a quantity and a price'; end if;
      clean := clean || jsonb_build_array(jsonb_build_object('label', trim(l->>'label'), 'qty', (l->>'qty')::numeric, 'rate', (l->>'rate')::numeric));
      sub := sub + (l->>'qty')::numeric * (l->>'rate')::numeric;
    end if;
  end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'Add at least one price line'; end if;
  if coalesce(p_tax, 0) < 0 or coalesce(p_tax, 0) > 25 then raise exception 'Tax rate must be between 0 and 25 percent'; end if;
  select coalesce(max(rev_no), 0) + 1 into n from public.change_revisions where change_id = p_change;
  insert into public.change_revisions (change_id, event_id, rev_no, lines, subtotal, tax_rate, total, crew_need, impact, created_by)
  values (p_change, c.event_id, n, clean, round(sub, 2), coalesce(p_tax, 0), round(sub * (1 + coalesce(p_tax, 0) / 100), 2),
    nullif(trim(p_crew_need), ''), nullif(trim(p_impact), ''), auth.uid()) returning id into rid;
  if coalesce(trim(p_note), '') <> '' then insert into public.change_notes (revision_id, event_id, note) values (rid, c.event_id, trim(p_note)); end if;
  update public.change_requests set status = 'proposed' where id = p_change;
  perform public.log_activity(c.event_id, 'change_proposed', c.title || ' (rev ' || n || ')');
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.add_change_position(p_change uuid, p_position text, p_date date, p_call time without time zone, p_hours numeric, p_headcount integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.change_requests; rid uuid; e public.events;
begin
  select * into c from public.change_requests where id = p_change;
  if c.id is null or not public.writes_client_finance(c.event_id) then raise exception 'Only the production company''s office staff can add positions'; end if;
  if c.status <> 'approved' then raise exception 'The planner has not approved this change'; end if;
  select * into e from public.events where id = c.event_id;
  if p_date < e.start_date or p_date > e.end_date then raise exception 'Pick a date within the show'; end if;
  if coalesce(trim(p_position), '') = '' or p_call is null then raise exception 'Enter the position and call time'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, change_id)
  values (c.event_id, trim(p_position), p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1), p_change) returning id into rid;
  perform public.log_activity(c.event_id, 'change_position_added', trim(p_position));
  return rid;
end $function$;

CREATE OR REPLACE FUNCTION public.respond_quote_request(p_req uuid, p_total numeric, p_scope text, p_decline boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.quote_requests; b public.briefs;
begin
  select * into r from public.quote_requests where id = p_req for update;
  if r.id is null or not public.is_member(r.production_org) or public.is_inhouse_tech(r.production_org) then raise exception 'Only the company asked can answer this request'; end if;
  select * into b from public.briefs where id = r.brief_id;
  if b.status <> 'open' or r.status not in ('requested','quoted') then raise exception 'This request is closed'; end if;
  if coalesce(p_decline, false) then
    update public.quote_requests set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), responded_at = now() where id = p_req;
  else
    if coalesce(p_total, 0) <= 0 then raise exception 'Enter your quote total'; end if;
    if coalesce(trim(p_scope), '') = '' then raise exception 'Describe what the quote covers'; end if;
    update public.quote_requests set status = 'quoted', quote_total = round(p_total, 2), quote_scope = left(trim(p_scope), 2000), responded_at = now() where id = p_req;
  end if;
end $function$;

-- Dashboard action items: client-quote and change-pricing tasks not shown to in-house techs.
CREATE OR REPLACE FUNCTION public.action_items()
 RETURNS TABLE(kind text, title text, event_name text, link text, due date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (select auth.uid() uid, public.pilot_today() today)
  select 'offer', 'Answer booking offer: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'sent' and r.work_date >= me.today
  union all
  select 'call_change', 'Answer call change: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and o.change_pending
  union all
  select 'hours_fix', 'Fix your worked hours', e.name, '/schedule?v=agenda', null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.events e on e.id = w.event_id, me
    where o.freelancer_id = me.uid and w.status = 'correction'
  union all
  select 'hours_due', 'Submit worked hours: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and r.work_date < me.today
      and not exists (select 1 from public.worked_hours w where w.offer_id = o.id)
  union all
  select 'quote', 'Review quote: ' || q.title || ' rev ' || q.rev, e.name, '/events/' || e.id || '/money', q.valid_until
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'sent' and public.is_member(e.planner_org)
  union all
  select 'change', 'Review change: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status = 'proposed' and public.is_member(e.planner_org)
  union all
  select 'invoice', 'Invoice to pay: ' || i.number, e.name, '/events/' || e.id || '/money', i.due_date
    from public.invoices i join public.events e on e.id = i.event_id, me
    where i.status = 'sent' and public.is_member(e.planner_org)
  union all
  select 'quote_fix', 'Revise quote: ' || q.title, e.name, '/events/' || e.id || '/money', null::date
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'changes' and public.is_member(e.production_org) and not public.is_inhouse_tech(e.production_org)
  union all
  select 'change_prep', 'Prepare change revision: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status in ('requested','revisions') and public.is_member(e.production_org) and not public.is_inhouse_tech(e.production_org)
  union all
  select 'route', case when r.returned_by_org is not null then 'Resend handed-back spots: ' else 'Send staffing: ' end || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'draft' and public.is_labor_coordinator(e.production_org)
      and exists (select 1 from public.quotes q where q.event_id = e.id and q.status = 'approved')
  union all
  select 'staff', 'Send an offer: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.handles_crew(r.labor_org) and r.work_date >= me.today
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
  union all
  select 'replace', 'Send a replacement: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.handles_crew(r.labor_org)
      and exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
  union all
  select 'hours_review', 'Review worked hours', e.name, '/events/' || e.id, null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = w.event_id, me
    where w.status = 'submitted' and public.handles_crew(r.labor_org)
  union all
  select 'checkin', 'Check in crew', e.name, '/events/' || e.id, l.work_date
    from public.show_leads l join public.events e on e.id = l.event_id, me
    where l.lead_user = me.uid and l.work_date between me.today and me.today + 1
 
  union all
  select 'gig_apps', 'Review gig applicants: ' || r.position, e.name, '/gigs', r.work_date
    from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id, me
    where g.status = 'open' and public.handles_crew(g.labor_org)
      and exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.status = 'applied')

  union all
  select 'qr_answer', 'Answer quote request: ' || b.title, b.title, '/requests', b.deadline
    from public.quote_requests q join public.briefs b on b.id = q.brief_id, me
    where q.status = 'requested' and b.status = 'open' and public.is_member(q.production_org) and not public.is_inhouse_tech(q.production_org)
  union all
  select 'qr_compare', 'Compare quotes: ' || b.title, b.title, '/requests', b.deadline
    from public.briefs b, me
    where b.status = 'open' and public.is_member(b.planner_org)
      and exists (select 1 from public.quote_requests q where q.brief_id = b.id and q.status = 'quoted')

  union all
  select 'task_due', 'Task: ' || t.title, coalesce(e.name, o.name), '/tasks', t.due
    from public.tasks t join public.orgs o on o.id = t.org_id left join public.events e on e.id = t.event_id, me
    where t.owner = me.uid and t.removed_at is null and not t.done and t.due is not null and t.due <= me.today + 1

  union all
  select 'rental_answer', 'Answer rental request: ' || r.title, r.title, '/rentals?tab=received', r.start_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = 'requested' and r.status = 'open' and public.is_warehouse(o.vendor_org)
  union all
  select 'rental_compare', 'Compare rental quotes: ' || r.title, r.title, '/rentals', r.start_date
    from public.rental_requests r, me
    where r.status = 'open' and public.is_warehouse(r.renter_org)
      and exists (select 1 from public.rental_offers o where o.request_id = r.id and o.status = 'quoted')
  union all
  select 'rental_deliver', 'Deliver rental: ' || r.title, r.title, '/rentals?tab=received', r.start_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = 'accepted' and public.is_warehouse(o.vendor_org) and r.start_date <= me.today + 2

  union all
  select 'gear_wrap', 'Check gear back in: ' || e.name, e.name, '/events/' || e.id || '/wrap', coalesce(e.end_date, e.start_date)
    from public.events e, me
    where coalesce(e.end_date, e.start_date) < me.today and coalesce(e.end_date, e.start_date) >= me.today - 30 and public.is_warehouse(e.production_org)
      and exists (select 1 from public.gear_lines l where l.event_id = e.id and l.status in ('pulled','packed','loaded'))
  union all
  select 'rental_return', 'Rental due back: ' || r.title, r.title, '/events/' || r.event_id || '/wrap', r.end_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = 'delivered' and r.end_date <= me.today and public.is_warehouse(r.renter_org)
  union all
  select 'rental_collect', 'Collect rental: ' || r.title, r.title, '/rentals?tab=received', r.end_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = 'delivered' and r.end_date < me.today and public.is_warehouse(o.vendor_org)

  union all
  select 'labor_bill', 'Bill for approved hours: ' || e.name, e.name, '/events/' || e.id || '/bill', coalesce(e.end_date, e.start_date)
    from public.events e, me
    where coalesce(e.end_date, e.start_date) < me.today and exists (
      select 1 from public.offers o join public.worked_hours w on w.offer_id = o.id and w.status = 'approved'
        join public.staffing_requests r on r.id = o.request_id join public.orgs lo on lo.id = r.labor_org and lo.kind = 'labor'
      where o.event_id = e.id and public.is_org_admin(r.labor_org)
        and not exists (select 1 from public.labor_invoices i, jsonb_array_elements(i.lines) l
          where i.status <> 'void' and i.event_id = e.id and l->>'offer_id' = o.id::text))
  union all
  select 'labor_invoice_pay', 'Labor invoice to pay: ' || i.number, e.name, '/billing', i.due_date
    from public.labor_invoices i join public.events e on e.id = i.event_id, me
    where i.status = 'sent' and public.is_labor_coordinator(i.production_org)

  union all
  select 'signup_review', 'Review sign-up: ' || coalesce(s.company_name, s.full_name), case when s.kind = 'company' then 'New company' else 'New freelancer' end, '/admin/signups', null::date
    from public.signup_requests s, me
    where s.status = 'pending' and s.kind in ('company','freelancer') and public.is_pilot_admin()
  union all
  select 'join_review', 'Approve or decline: ' || s.full_name, (select o.name from public.orgs o where o.id = s.org_id), '/team', null::date
    from public.signup_requests s, me
    where s.status = 'pending' and s.kind = 'join' and public.is_org_admin(s.org_id)
 order by 5 nulls last, 2;
$function$;

-- Notifications (and the emails generated from them): quote and quote-request notices skip in-house techs.
CREATE OR REPLACE FUNCTION public.notify_org(p_org uuid, p_event uuid, p_kind text, p_title text, p_link text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, p_kind, left(p_title, 240), p_link from public.memberships m
  where p_org is not null and m.org_id = p_org and m.user_id is distinct from auth.uid()
    -- client-finance notices (quotes, quote requests) never go to in-house techs; emails are generated from these rows
    and not (p_kind ~ '^(quote_|qr_)' and public.is_inhouse_tech_user(p_org, m.user_id));
$function$;


commit;

-- NO ROUTINE ROLLBACK. Restoring the old definitions re-opens the disclosure, so it is not a recovery option
-- (owner instruction, #12). Recovery is forward-fix only, in a new reviewed transaction:
--   * an office user wrongly refused: correct the grant with set_finance_access, or fix the access helper;
--   * a function error: replace that one function with a corrected version that keeps the access checks;
--   * the app misbehaves: revert the app alone; the database stays protective and the app fails closed.
-- If the transaction fails part-way nothing is applied (single transaction), so there is nothing to undo.
