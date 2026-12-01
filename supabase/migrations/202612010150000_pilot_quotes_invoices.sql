-- Phase 7: quote builder (drafts, line items, tax, revisions) and invoices. Live billing stays off:
-- nothing is charged; "paid" is a record that money arrived outside the app.
create sequence if not exists public.quote_no_seq start 1051;
create sequence if not exists public.invoice_no_seq start 2215;

alter table public.quotes
  add column if not exists number text,
  add column if not exists rev int not null default 1,
  add column if not exists lines jsonb not null default '[]',
  add column if not exists subtotal numeric(12,2),
  add column if not exists tax_rate numeric(6,3) not null default 0,
  add column if not exists valid_until date,
  add column if not exists notes text,
  add column if not exists approved_rev int,
  add column if not exists change_note text,
  add column if not exists created_by uuid references auth.users;
alter table public.quotes drop constraint if exists quotes_status_check;
alter table public.quotes add constraint quotes_status_check check (status in ('draft','sent','changes','approved','declined'));
update public.quotes set number = 'Q-' || nextval('public.quote_no_seq') where number is null;
update public.quotes set subtotal = amount where subtotal is null;

-- Drafts are production-only.
alter policy quotes_select on public.quotes using (
  public.event_role(event_id) = 'production' or (public.event_role(event_id) = 'planner' and status <> 'draft')
);

create table if not exists public.quote_revisions (
  quote_id uuid not null references public.quotes on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  rev int not null,
  lines jsonb not null, subtotal numeric(12,2) not null, tax_rate numeric(6,3) not null, amount numeric(12,2) not null,
  valid_until date, notes text,
  created_by uuid references auth.users, created_at timestamptz not null default now(),
  primary key (quote_id, rev)
);
alter table public.quote_revisions enable row level security;
create policy quote_revisions_select on public.quote_revisions for select to authenticated using (public.event_role(event_id) in ('planner','production'));

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  number text not null unique default ('INV-' || nextval('public.invoice_no_seq')),
  kind text not null default 'final' check (kind in ('deposit','progress','final')),
  lines jsonb not null default '[]',
  subtotal numeric(12,2) not null default 0, tax_rate numeric(6,3) not null default 0, total numeric(12,2) not null default 0,
  due_date date, notes text,
  status text not null default 'draft' check (status in ('draft','sent','paid','void')),
  created_by uuid references auth.users, created_at timestamptz not null default now(),
  sent_at timestamptz, paid_at timestamptz, paid_note text, voided_at timestamptz
);
alter table public.invoices enable row level security;
create policy invoices_select on public.invoices for select to authenticated using (
  public.event_role(event_id) = 'production' or (public.event_role(event_id) = 'planner' and status <> 'draft')
);

-- Clean and total a list of lines: [{"label","qty","rate"}].
create or replace function public.money_lines(p_lines jsonb, out clean jsonb, out subtotal numeric)
language plpgsql immutable set search_path = '' as $$
declare l jsonb;
begin
  clean := '[]'; subtotal := 0;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    if coalesce(trim(l->>'label'), '') <> '' then
      if coalesce((l->>'qty')::numeric, 0) <= 0 or (l->>'rate')::numeric is null then raise exception 'Each line needs a quantity and a price'; end if;
      clean := clean || jsonb_build_array(jsonb_build_object('label', left(trim(l->>'label'), 200), 'qty', (l->>'qty')::numeric, 'rate', (l->>'rate')::numeric));
      subtotal := subtotal + (l->>'qty')::numeric * (l->>'rate')::numeric;
    end if;
  end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'Add at least one line'; end if;
  subtotal := round(subtotal, 2);
end $$;

-- Production creates or edits a quote. Editing a quote the planner has seen makes a new revision.
create or replace function public.save_quote(p_event uuid, p_quote uuid, p_title text, p_lines jsonb, p_tax numeric, p_valid date, p_notes text, p_send boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare q public.quotes; m record; amt numeric; qid uuid; newrev int;
begin
  if public.event_role(p_event) is distinct from 'production' then raise exception 'Only the production company can write quotes'; end if;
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
end $$;

-- The planner approves the exact revision they saw.
create or replace function public.approve_quote_rev(p_quote uuid, p_rev int) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or public.event_role(q.event_id) is distinct from 'planner' then raise exception 'Only the event planner can approve this quote'; end if;
  if q.status <> 'sent' then raise exception 'This quote is not waiting for approval'; end if;
  if p_rev is distinct from q.rev then raise exception 'This quote was updated to revision %. Review the latest one.', q.rev; end if;
  if exists (select 1 from public.quotes where event_id = q.event_id and status = 'approved') then raise exception 'This show already has an approved quote'; end if;
  update public.quotes set status = 'approved', approved_by = auth.uid(), approved_at = now(), approved_rev = q.rev where id = p_quote;
  update public.events set status = 'approved' where id = q.event_id;
  perform public.log_activity(q.event_id, 'quote_approved', q.title || ' rev ' || q.rev);
end $$;

create or replace function public.approve_quote(p_quote uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.approve_quote_rev(p_quote, (select rev from public.quotes where id = p_quote));
end $$;

create or replace function public.request_quote_changes(p_quote uuid, p_rev int, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or public.event_role(q.event_id) is distinct from 'planner' then raise exception 'Only the event planner can answer this quote'; end if;
  if q.status <> 'sent' then raise exception 'This quote is not waiting for your answer'; end if;
  if p_rev is distinct from q.rev then raise exception 'This quote was updated to revision %. Review the latest one.', q.rev; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Say what should change'; end if;
  update public.quotes set status = 'changes', change_note = trim(p_note) where id = p_quote;
  perform public.log_activity(q.event_id, 'quote_changes_requested', q.title || ' rev ' || q.rev);
end $$;

-- What the show is worth and what has been invoiced and recorded as paid.
create or replace function public.event_money(p_event uuid)
returns table (quote_total numeric, changes_total numeric, revised_total numeric, invoiced numeric, paid numeric, balance numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare qt numeric; ct numeric; inv numeric; pd numeric;
begin
  if coalesce(public.event_role(p_event), '') not in ('planner','production') then raise exception 'Not found'; end if;
  select coalesce(sum(amount), 0) into qt from public.quotes where event_id = p_event and status = 'approved';
  select coalesce(sum(r.total), 0) into ct from public.change_requests c
    join lateral (select x.total from public.change_revisions x where x.change_id = c.id order by x.rev_no desc limit 1) r on true
    where c.event_id = p_event and c.status = 'approved';
  select coalesce(sum(total) filter (where status in ('sent','paid')), 0), coalesce(sum(total) filter (where status = 'paid'), 0) into inv, pd
    from public.invoices where event_id = p_event;
  return query select qt, ct, qt + ct, inv, pd, qt + ct - pd;
end $$;

create or replace function public.save_invoice(p_event uuid, p_invoice uuid, p_kind text, p_lines jsonb, p_tax numeric, p_due date, p_notes text, p_send boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.invoices; m record; iid uuid;
begin
  if public.event_role(p_event) is distinct from 'production' then raise exception 'Only the production company can write invoices'; end if;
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
end $$;

create or replace function public.set_invoice_status(p_invoice uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if i.id is null or public.event_role(i.event_id) is distinct from 'production' then raise exception 'Only the production company can update invoices'; end if;
  if p_status = 'paid' then
    if i.status <> 'sent' then raise exception 'Only sent invoices can be marked paid'; end if;
    update public.invoices set status = 'paid', paid_at = now(), paid_note = nullif(trim(p_note), '') where id = p_invoice;
  elsif p_status = 'void' then
    if i.status not in ('draft','sent') then raise exception 'Paid invoices cannot be voided in the pilot'; end if;
    update public.invoices set status = 'void', voided_at = now() where id = p_invoice;
  else raise exception 'Unknown status';
  end if;
  perform public.log_activity(i.event_id, 'invoice_' || p_status, i.number);
end $$;

revoke execute on function public.money_lines(jsonb), public.save_quote(uuid, uuid, text, jsonb, numeric, date, text, boolean), public.approve_quote_rev(uuid, int),
  public.request_quote_changes(uuid, int, text), public.event_money(uuid), public.save_invoice(uuid, uuid, text, jsonb, numeric, date, text, boolean),
  public.set_invoice_status(uuid, text, text) from public, anon;
grant execute on function public.save_quote(uuid, uuid, text, jsonb, numeric, date, text, boolean), public.approve_quote_rev(uuid, int),
  public.request_quote_changes(uuid, int, text), public.event_money(uuid), public.save_invoice(uuid, uuid, text, jsonb, numeric, date, text, boolean),
  public.set_invoice_status(uuid, text, text) to authenticated;
