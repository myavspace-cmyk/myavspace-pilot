-- DRAFT ONLY: NOT A MIGRATION. Financial integrity: no duplicate charges, and correction/adjustment history, for each
-- ledger (review package, migration 3b). Verified against stub tables with concurrent sessions in a throwaway local
-- Postgres 16, never the project database. No payments, payouts or fees: billing stays off; nothing here charges anyone.
-- Existing data (read-only pilot lookup 2026-12-15): 0 shifts billed twice, 0 events with more than one live final
-- invoice, 0 events invoiced above quote + approved changes, 0 rental requests with two booked offers. No cleanup needed.

-- F1. Labor company -> production: a shift can be on at most one live labor invoice. Today create_labor_invoice checks
--     "not already billed" with NOT EXISTS over jsonb and no lock, so two concurrent sends can bill a shift twice.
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
--   create_labor_invoice: after inserting the invoice, for each shift line:
--       insert into public.labor_invoice_items (invoice_id, offer_id) values (iid, b.offer_id);
--     wrapped in: exception when unique_violation then raise exception 'One of these shifts is already on an invoice. Refresh and try again.';
--   set_labor_invoice('void'): update public.labor_invoice_items set voided_at = now() where invoice_id = p_invoice;
--   labor_billable: "not on a live item" replaces the jsonb NOT EXISTS (same meaning, indexed).
--   Backfill: one item per shift line of each non-void invoice (pilot: 1 sent invoice); voided invoices' items with voided_at.

-- F2. Production -> client: invoices can't exceed what the client approved, and there is one live final invoice per show.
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
--   save_invoice gains p_credit_for (default null) and, when p_send, calls
--       perform public.check_client_invoice(p_event, p_invoice, p_kind, v_subtotal, p_credit_for);
--   before setting status 'sent'. Credit notes notify the planner like invoices.

-- F3. Rentals: at most one booked offer per rental request (accept_rental_offer already serializes; this makes it a rule).
create unique index rental_offers_one_booked on public.rental_offers (request_id) where status in ('accepted', 'delivered', 'returned');

-- F4. Correction and adjustment history (append-only, per ledger; visible to that ledger's owners only).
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

-- Corrections: see check_client_invoice (F2). Voids and credit notes are recorded above.

-- ROLLBACK: drop triggers *_history; drop table financial_adjustments, labor_invoice_items; drop indexes
-- invoices_one_live_final, rental_offers_one_booked; drop functions client_approved_total, check_client_invoice; restore create_labor_invoice,
-- set_labor_invoice, labor_billable and save_invoice from their migrations; drop invoices.credit_for.
