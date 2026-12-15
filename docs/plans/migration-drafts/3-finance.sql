-- Stage 3: change orders and financial integrity. EXECUTABLE DRAFT (throwaway local full schema only). Depends on
-- migration 0 (finance access checks are kept) and stage 2. Apply as ONE transaction. Billing stays off: nothing here
-- charges, pays out or computes fees. Preflight (read-only, built in): stops if existing data already breaks a new rule.

do $$ begin
  if exists (select 1 from public.invoices where kind = 'final' and status <> 'void' group by event_id having count(*) > 1) then
    raise exception 'Preflight: a show has more than one live final invoice'; end if;
  if exists (select 1 from public.rental_offers where status in ('accepted','delivered','returned') group by request_id having count(*) > 1) then
    raise exception 'Preflight: a rental request has more than one booked offer'; end if;
  if exists (select l->>'offer_id' from public.labor_invoices i, jsonb_array_elements(i.lines) l
             where i.status <> 'void' and l ? 'offer_id' group by 1 having count(*) > 1) then
    raise exception 'Preflight: a shift is on more than one live labor invoice'; end if;
end $$;


-- F1. One live labor invoice per shift.
create table public.labor_invoice_items (
  invoice_id uuid not null references public.labor_invoices(id) on delete cascade,
  offer_id uuid not null references public.offers(id) on delete cascade,
  voided_at timestamptz,
  primary key (invoice_id, offer_id));
create unique index labor_invoice_items_live on public.labor_invoice_items (offer_id) where voided_at is null;
alter table public.labor_invoice_items enable row level security;
create policy labor_invoice_items_read on public.labor_invoice_items for select to authenticated using (
  exists (select 1 from public.labor_invoices i where i.id = invoice_id and (public.is_member(i.labor_org) or public.is_labor_coordinator(i.production_org))));
revoke insert, update, delete, truncate on public.labor_invoice_items from anon, authenticated;

-- F2. Client invoices: cap, one live final, credit notes.
create unique index invoices_one_live_final on public.invoices (event_id) where kind = 'final' and status <> 'void';
create or replace function public.client_approved_total(p_event uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select q.subtotal from public.quotes q where q.event_id = p_event and q.status = 'approved'), 0)
       + coalesce((select sum(r.subtotal) from public.change_requests c
                   join lateral (select subtotal from public.change_revisions r where r.change_id = c.id order by rev_no desc limit 1) r on true
                   where c.event_id = p_event and c.status = 'approved'), 0) $$;
revoke execute on function public.client_approved_total(uuid) from public, anon, authenticated;
alter table public.invoices add column credit_for uuid references public.invoices(id);
alter table public.invoices drop constraint if exists invoices_kind_check;
alter table public.invoices add constraint invoices_kind_check check (kind in ('deposit', 'progress', 'final', 'credit'));

-- Called by save_invoice when an invoice is SENT (drafts are free). Rules, all under one per-show lock:
--   deposits and installments (progress) are ordinary invoices: each positive, all counted toward the cap;
--   cap: everything sent or paid (credits negative) + this <= quote + latest approved change revisions;
--   one live final invoice per show (index above);
--   credit note: kind 'credit', negative, for a SENT or PAID invoice of the same show, and all credits for that invoice
--     together never exceed it; credits lower the invoiced total, so the amount can be re-invoiced correctly;
--   correction: a SENT invoice is voided and reissued (set_invoice_status already allows void only from 'sent');
--     a PAID invoice is never voided: it gets a credit note, then a corrected invoice.
create or replace function public.check_client_invoice(p_event uuid, p_invoice uuid, p_kind text, p_subtotal numeric, p_credit_for uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare orig public.invoices; credited numeric; billed numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice:' || p_event::text, 0));
  if p_kind = 'credit' then
    if p_credit_for is null then raise exception 'A credit note must name the invoice it credits'; end if;
    select * into orig from public.invoices where id = p_credit_for for update;
    if orig.id is null or orig.event_id <> p_event then raise exception 'That invoice isn''t on this show'; end if;
    if orig.status not in ('sent', 'paid') or orig.kind = 'credit' then raise exception 'Only a sent or paid invoice can be credited'; end if;
    if p_subtotal >= 0 then raise exception 'A credit note must be a negative amount'; end if;
    select coalesce(sum(-subtotal), 0) into credited from public.invoices
     where credit_for = p_credit_for and status in ('sent', 'paid') and id is distinct from p_invoice;
    if credited - p_subtotal > orig.subtotal + 0.005 then
      raise exception 'This would credit more than invoice % (% already credited)', orig.number, credited; end if;
  else
    if p_credit_for is not null then raise exception 'Only a credit note can point to another invoice'; end if;
    if p_subtotal <= 0 then raise exception 'An invoice must be a positive amount. Use a credit note to reduce one.'; end if;
  end if;
  select coalesce(sum(subtotal), 0) into billed from public.invoices
   where event_id = p_event and status in ('sent', 'paid') and id is distinct from p_invoice;
  if billed + p_subtotal > public.client_approved_total(p_event) + 0.005 then
    raise exception 'This would invoice more than the client approved (quote plus approved change orders). Add a change order first.';
  end if;
end $$;
revoke execute on function public.check_client_invoice(uuid, uuid, text, numeric, uuid) from public, anon, authenticated;

-- F3. One booked offer per rental request.
create unique index rental_offers_one_booked on public.rental_offers (request_id) where status in ('accepted', 'delivered', 'returned');


-- F4. Append-only correction and adjustment history.
create table public.financial_adjustments (
  id uuid primary key default gen_random_uuid(),
  ledger text not null check (ledger in ('client', 'labor_invoice', 'crew_pay', 'rental')),
  event_id uuid references public.events(id) on delete cascade,
  ref_table text not null, ref_id uuid not null,
  kind text not null check (kind in ('void', 'credit', 'hours_correction', 'rate_change', 'status_change')),
  before jsonb, after jsonb,
  reason text check (length(reason) <= 500),
  actor uuid default auth.uid(),
  at timestamptz not null default now());
alter table public.financial_adjustments enable row level security;
revoke insert, update, delete, truncate on public.financial_adjustments from anon, authenticated;     -- triggers only
-- Read: client ledger -> event planner + production; labor_invoice -> that labor company + production labor coordinators;
-- crew_pay -> the person + their labor company (never production or planner); rental -> renter (sees_gear) + vendor.
-- (policies spelled out per ledger in the real migration, reusing the existing visibility helpers)

create or replace function public.trg_worked_hours_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.hours is distinct from old.hours or new.status is distinct from old.status then
    insert into public.financial_adjustments (ledger, event_id, ref_table, ref_id, kind, before, after)
    values ('crew_pay', new.event_id, 'worked_hours', new.offer_id,
            case when new.hours is distinct from old.hours then 'hours_correction' else 'status_change' end,
            jsonb_build_object('hours', old.hours, 'status', old.status), jsonb_build_object('hours', new.hours, 'status', new.status));
  end if;
  return null;
end $$;
create trigger worked_hours_history after update on public.worked_hours for each row execute function public.trg_worked_hours_history();

create or replace function public.trg_offer_pay_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.pay_rate is distinct from old.pay_rate or new.pay_unit is distinct from old.pay_unit then
    insert into public.financial_adjustments (ledger, event_id, ref_table, ref_id, kind, before, after)
    select 'crew_pay', o.event_id, 'offer_pay', new.offer_id, 'rate_change',
           jsonb_build_object('rate', old.pay_rate, 'unit', old.pay_unit), jsonb_build_object('rate', new.pay_rate, 'unit', new.pay_unit)
    from public.offers o where o.id = new.offer_id;
  end if;
  return null;
end $$;
create trigger offer_pay_history after update on public.offer_pay for each row execute function public.trg_offer_pay_history();

create or replace function public.trg_invoice_status_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    insert into public.financial_adjustments (ledger, event_id, ref_table, ref_id, kind, before, after)
    values (case tg_table_name when 'invoices' then 'client' when 'labor_invoices' then 'labor_invoice' else 'crew_pay' end,
            new.event_id, tg_table_name, new.id, case when new.status = 'void' then 'void' else 'status_change' end,
            jsonb_build_object('status', old.status, 'total', old.total), jsonb_build_object('status', new.status, 'total', new.total));
  end if;
  return null;
end $$;
create trigger invoices_history after update on public.invoices for each row execute function public.trg_invoice_status_history();
create trigger labor_invoices_history after update on public.labor_invoices for each row execute function public.trg_invoice_status_history();
-- crew_invoices: same trigger in the real migration (its event comes from its items; ref by invoice id).


-- Read access to the history, per ledger (no write grants; triggers write it).
grant select on public.financial_adjustments to authenticated;
create policy financial_adjustments_select on public.financial_adjustments for select to authenticated using (
  case ledger
    when 'client' then public.sees_client_finance(event_id)
    when 'labor_invoice' then exists (select 1 from public.labor_invoices i where i.id = ref_id and (public.is_member(i.labor_org) or public.is_labor_coordinator(i.production_org)))
    when 'crew_pay' then exists (select 1 from public.offers o join public.staffing_requests r on r.id = o.request_id where o.id = ref_id
                                 and (o.freelancer_id = (select auth.uid()) or (r.labor_org is not null and public.sees_crew_pay(r.labor_org))))   -- same rule as current pay (migration 0b)
    else false end);

-- Backfill labor invoice items from existing invoices (voided invoices' items marked voided).
insert into public.labor_invoice_items (invoice_id, offer_id, voided_at)
select i.id, (l->>'offer_id')::uuid, case when i.status = 'void' then now() end
from public.labor_invoices i, jsonb_array_elements(i.lines) l where l ? 'offer_id'
on conflict do nothing;

-- create_labor_invoice: items written in the same transaction; a second concurrent send for a shift fails.
CREATE OR REPLACE FUNCTION public.create_labor_invoice(p_event uuid, p_labor uuid, p_lines jsonb, p_extra jsonb, p_notes text, p_due date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.events; ln jsonb; b record; v_rate numeric; out_lines jsonb := '[]'::jsonb; tot numeric := 0; n int := 0; iid uuid; v_amt numeric; v_label text;
begin
  if not public.is_org_admin(p_labor) or not exists (select 1 from public.orgs where id = p_labor and kind = 'labor') then
    raise exception 'Only a labor company admin can send invoices'; end if;
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Not found'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Pick the shifts to bill'; end if;
  if jsonb_array_length(p_lines) > 500 then raise exception 'Too many shifts at once'; end if;
  for ln in select value from jsonb_array_elements(p_lines) loop
    select * into b from public.labor_billable(p_event) x where x.offer_id::text = ln->>'offer_id' and x.labor_org = p_labor;
    if not found then raise exception 'Some shifts are already billed or not approved'; end if;
    continue when out_lines @> jsonb_build_array(jsonb_build_object('offer_id', b.offer_id));
    v_rate := case when coalesce(ln->>'rate', '') ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then (ln->>'rate')::numeric end;
    if coalesce(v_rate, 0) <= 0 then raise exception 'Enter a rate for % on %', b.job_position, to_char(b.work_date, 'Mon DD'); end if;
    v_amt := round(b.bill_hours * v_rate, 2);
    out_lines := out_lines || jsonb_build_object('offer_id', b.offer_id, 'date', b.work_date, 'position', b.job_position, 'name', b.crew_name,
      'hours', b.hours, 'qty', b.bill_hours, 'rate', v_rate, 'amount', v_amt,
      'label', b.job_position || ' · ' || coalesce(b.crew_name, 'Crew') || ' · ' || to_char(b.work_date, 'Mon DD'));
    tot := tot + v_amt; n := n + 1;
  end loop;
  if p_extra is not null and jsonb_typeof(p_extra) = 'array' then
    if jsonb_array_length(p_extra) > 10 then raise exception 'Up to 10 extra lines'; end if;
    for ln in select value from jsonb_array_elements(p_extra) loop
      v_label := left(nullif(trim(ln->>'label'), ''), 200);
      v_amt := case when coalesce(ln->>'amount', '') ~ '^-?[0-9]{1,7}(\.[0-9]{1,2})?$' then (ln->>'amount')::numeric end;
      continue when v_label is null and v_amt is null;
      if v_label is null or v_amt is null or v_amt = 0 then raise exception 'Each extra line needs a description and an amount'; end if;
      out_lines := out_lines || jsonb_build_object('label', v_label, 'qty', 1, 'rate', v_amt, 'amount', round(v_amt, 2));
      tot := tot + round(v_amt, 2);
    end loop;
  end if;
  if tot <= 0 then raise exception 'The invoice total must be more than zero'; end if;
  insert into public.labor_invoices (event_id, labor_org, production_org, lines, total, notes, due_date, created_by)
  values (p_event, p_labor, e.production_org, out_lines, tot, nullif(left(trim(p_notes), 1000), ''), p_due, auth.uid())
  returning id into iid;
  begin
    insert into public.labor_invoice_items (invoice_id, offer_id)
    select iid, (l->>'offer_id')::uuid from jsonb_array_elements(out_lines) l where l ? 'offer_id';
  exception when unique_violation then
    raise exception 'One of these shifts is already on an invoice. Refresh and try again.';
  end;
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, 'labor_invoice', left((select name from public.orgs where id = p_labor) || ' sent an invoice for ' || e.name || ': $' || to_char(tot, 'FM999,999,990.00'), 240), '/billing'
  from public.memberships m where m.org_id = e.production_org and (m.role = 'admin' or m.department = 'labor') and m.user_id is distinct from auth.uid();
  return iid;
end $function$;

CREATE OR REPLACE FUNCTION public.set_labor_invoice(p_invoice uuid, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.labor_invoices; ev text;
begin
  select * into i from public.labor_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice not found'; end if;
  select name into ev from public.events where id = i.event_id;
  if p_status = 'paid' then
    if not public.is_labor_coordinator(i.production_org) then raise exception 'Only the production company''s admins or labor coordinators can record payment'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be marked paid'; end if;
    update public.labor_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(p_note), 200), '') where id = p_invoice;
    perform public.notify_org(i.labor_org, i.event_id, 'labor_invoice_paid', i.number || ' for ' || ev || ' was recorded as paid', '/billing');
  elsif p_status = 'void' then
    if not public.is_org_admin(i.labor_org) then raise exception 'Only the labor company can void its invoice'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be voided'; end if;
    update public.labor_invoices set status = 'void' where id = p_invoice;
    update public.labor_invoice_items set voided_at = now() where invoice_id = p_invoice;
    insert into public.notifications (user_id, event_id, kind, title, link)
    select m.user_id, i.event_id, 'labor_invoice_void', i.number || ' for ' || ev || ' was voided', '/billing'
    from public.memberships m where m.org_id = i.production_org and (m.role = 'admin' or m.department = 'labor');
  else
    raise exception 'Unknown status';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.labor_billable(p_event uuid)
 RETURNS TABLE(offer_id uuid, labor_org uuid, labor_name text, work_date date, job_position text, crew_name text, hours numeric, bill_hours numeric, rate numeric, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, r.labor_org, lo.name, r.work_date, r.position, p.full_name, w.hours,
    greatest(w.hours, coalesce(br.min_hours, 0)), br.rate, round(greatest(w.hours, coalesce(br.min_hours, 0)) * br.rate, 2)
  from public.offers o
  join public.worked_hours w on w.offer_id = o.id and w.status = 'approved'
  join public.staffing_requests r on r.id = o.request_id
  join public.events e on e.id = o.event_id
  join public.orgs lo on lo.id = r.labor_org and lo.kind = 'labor'
  left join public.profiles p on p.id = o.freelancer_id
  left join public.labor_bill_rates br on br.labor_org = r.labor_org and lower(trim(br.position)) = lower(trim(r.position)) and br.removed_at is null
  where o.event_id = p_event and r.labor_org <> e.production_org and public.is_member(r.labor_org)
    and not exists (select 1 from public.labor_invoice_items li where li.offer_id = o.id and li.voided_at is null)
  order by r.work_date, r.position, p.full_name;
$function$;

-- save_invoice: credit notes (p_credit_for), and every send checked by check_client_invoice. Signature change.
drop function public.save_invoice(uuid, uuid, text, jsonb, numeric, date, text, boolean);
CREATE OR REPLACE FUNCTION public.save_invoice(p_event uuid, p_invoice uuid, p_kind text, p_lines jsonb, p_tax numeric, p_due date, p_notes text, p_send boolean, p_credit_for uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.invoices; m record; iid uuid;
begin
  if not public.writes_client_finance(p_event) then raise exception 'Only the production company''s office staff can write invoices'; end if;
  if not exists (select 1 from public.quotes where event_id = p_event and status = 'approved') then raise exception 'Invoices open after the quote is approved'; end if;
  if p_kind is null or p_kind not in ('deposit','progress','final','credit') then raise exception 'Pick an invoice type'; end if;
  if coalesce(p_tax, 0) < 0 or coalesce(p_tax, 0) > 25 then raise exception 'Tax rate must be between 0 and 25 percent'; end if;
  select * into m from public.money_lines(p_lines);
  if p_send then perform public.check_client_invoice(p_event, p_invoice, p_kind, m.subtotal, p_credit_for); end if;
  if p_invoice is null then
    insert into public.invoices (event_id, kind, lines, subtotal, tax_rate, total, due_date, notes, status, created_by, sent_at, credit_for)
    values (p_event, p_kind, m.clean, m.subtotal, coalesce(p_tax, 0), round(m.subtotal * (1 + coalesce(p_tax, 0) / 100), 2), p_due, nullif(trim(p_notes), ''),
      case when p_send then 'sent' else 'draft' end, auth.uid(), case when p_send then now() end, p_credit_for) returning id into iid;
  else
    select * into i from public.invoices where id = p_invoice and event_id = p_event for update;
    if i.id is null then raise exception 'Invoice not found'; end if;
    if i.status <> 'draft' then raise exception 'Only draft invoices can be edited. Void it and send a new one.'; end if;
    update public.invoices set kind = p_kind, credit_for = p_credit_for, lines = m.clean, subtotal = m.subtotal, tax_rate = coalesce(p_tax, 0),
      total = round(m.subtotal * (1 + coalesce(p_tax, 0) / 100), 2), due_date = p_due, notes = nullif(trim(p_notes), ''),
      status = case when p_send then 'sent' else 'draft' end, sent_at = case when p_send then now() end
    where id = p_invoice;
    iid := p_invoice;
  end if;
  if p_send then perform public.log_activity(p_event, 'invoice_sent', (select number from public.invoices where id = iid)); end if;
  return iid;
end $function$;
revoke execute on function public.save_invoice(uuid, uuid, text, jsonb, numeric, date, text, boolean, uuid) from public, anon;
grant execute on function public.save_invoice(uuid, uuid, text, jsonb, numeric, date, text, boolean, uuid) to authenticated;

-- Change orders: line categories, authorized approvers with limits, call changes linked to change orders.
create table public.change_approvers (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  approval_limit numeric check (approval_limit is null or approval_limit >= 0),   -- null = no limit
  set_by uuid not null default auth.uid(), set_at timestamptz not null default now(),
  primary key (org_id, user_id));
alter table public.change_approvers enable row level security;
revoke all on public.change_approvers from anon, authenticated;
grant select on public.change_approvers to authenticated;
create policy change_approvers_select on public.change_approvers for select to authenticated using (public.is_member(org_id));
-- No rows for a planner company = every member may approve with no limit (today's behaviour, unchanged until a company opts in).
create or replace function public.set_change_approver(p_org uuid, p_user uuid, p_on boolean, p_limit numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change approvers'; end if;
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_user) then raise exception 'Not a member of this company'; end if;
  if p_on then insert into public.change_approvers (org_id, user_id, approval_limit) values (p_org, p_user, p_limit)
    on conflict (org_id, user_id) do update set approval_limit = excluded.approval_limit, set_by = auth.uid(), set_at = now();
  else delete from public.change_approvers where org_id = p_org and user_id = p_user; end if;
end $$;
revoke execute on function public.set_change_approver(uuid, uuid, boolean, numeric) from public, anon;
grant execute on function public.set_change_approver(uuid, uuid, boolean, numeric) to authenticated;

alter table public.call_changes add column change_id uuid references public.change_requests(id) on delete set null;
create or replace function public.link_call_change(p_call_change uuid, p_change uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare cc public.call_changes; c public.change_requests;
begin
  select * into cc from public.call_changes where id = p_call_change for update;
  select * into c from public.change_requests where id = p_change;
  if cc.id is null or c.id is null or cc.event_id <> c.event_id then raise exception 'Not found'; end if;
  if not public.writes_client_finance(c.event_id) then raise exception 'Only the production company''s office staff can link changes'; end if;
  update public.call_changes set change_id = p_change where id = p_call_change;
end $$;
revoke execute on function public.link_call_change(uuid, uuid) from public, anon;
grant execute on function public.link_call_change(uuid, uuid) to authenticated;

-- propose_change: each line carries a category (old lines read as 'other').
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
      if coalesce(l->>'category', 'other') not in ('labor','hours','overtime','equipment','rentals','transportation','rooms','production_services','other') then
        raise exception 'Unknown category %', l->>'category'; end if;
      clean := clean || jsonb_build_array(jsonb_build_object('label', trim(l->>'label'), 'qty', (l->>'qty')::numeric, 'rate', (l->>'rate')::numeric,
        'category', coalesce(l->>'category', 'other')));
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

-- respond_change: approver list and limits (only once a planner company names approvers).
CREATE OR REPLACE FUNCTION public.respond_change(p_change uuid, p_rev integer, p_action text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.change_requests; latest int;
begin
  select * into c from public.change_requests where id = p_change for update;
  if c.id is null or public.event_role(c.event_id) is distinct from 'planner' then raise exception 'Only the event planner can answer a change'; end if;
  if p_action is null or p_action not in ('approve','decline','revise') then raise exception 'Unknown answer'; end if;
  if c.status <> 'proposed' then raise exception 'There is no revision waiting for your answer'; end if;
  select max(rev_no) into latest from public.change_revisions where change_id = p_change;
  if p_rev is distinct from latest then raise exception 'This revision was replaced by revision %. Review the latest one.', latest; end if;
  if p_action = 'approve' and exists (select 1 from public.change_approvers a join public.events e on e.planner_org = a.org_id where e.id = c.event_id) then
    -- the planner company has named its approvers: only they may approve, within their limit (read inside the row lock)
    if not exists (select 1 from public.change_approvers a join public.events e on e.planner_org = a.org_id
                   where e.id = c.event_id and a.user_id = auth.uid()
                     and (a.approval_limit is null or a.approval_limit >= (select r.total from public.change_revisions r where r.change_id = p_change and r.rev_no = latest))) then
      raise exception 'This change needs an approver with a higher limit'; end if;
  end if;
  if p_action = 'revise' and coalesce(trim(p_note), '') = '' then raise exception 'Say what should be revised'; end if;
  update public.change_requests set status = case p_action when 'approve' then 'approved' when 'decline' then 'declined' when 'revise' then 'revisions' end,
    decided_at = case when p_action in ('approve','decline') then now() end, decided_by = auth.uid(), decision_note = nullif(trim(p_note), '')
  where id = p_change;
  perform public.log_activity(c.event_id, 'change_' || case p_action when 'approve' then 'approved' when 'decline' then 'declined' else 'revisions_asked' end, c.title || ' (rev ' || latest || ')');
end $function$;

-- ROLLBACK (one transaction): void any credit notes first (the script refuses if a credit note exists that isn't void);
-- restore create_labor_invoice, set_labor_invoice, labor_billable, save_invoice (8 args), propose_change and respond_change
-- from migration 0 / their migrations; drop the history triggers, tables financial_adjustments, labor_invoice_items,
-- change_approvers; drop indexes invoices_one_live_final, rental_offers_one_booked; drop column call_changes.change_id,
-- invoices.credit_for; restore the invoices kind check; drop functions check_client_invoice, client_approved_total,
-- set_change_approver, link_call_change.
