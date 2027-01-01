-- Freelancers invoice companies that aren't on MyAVSpace (owner request 2026-12-31).
-- * Who: freelancers only (on at least one labor company's roster as a freelancer, not in-house staff).
-- * Saved outside clients (name, email, optional address), private to the freelancer who added them.
-- * Free-form lines (description, quantity, rate), optional tax % and due date. Totals are worked out here, not in the app.
-- * Draft → sent → paid (recorded, as everywhere in the pilot: no money moves) or void. Drafts can be deleted.
-- * Sent invoices can be downloaded as a PDF and emailed with the existing "Email this invoice" (kind 'outside').
-- Nothing here is visible to anyone but the freelancer, except through a link they email.
-- Rollback: supabase/rollback/20261231060000_outside_invoices_rollback.sql
begin;

create sequence public.outside_invoice_no_seq start 1001;
revoke all on sequence public.outside_invoice_no_seq from public, anon, authenticated;

create table public.outside_clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  email text check (email is null or length(email) between 3 and 254),
  address text check (address is null or length(address) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index outside_clients_user on public.outside_clients (user_id, name);

create table public.outside_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('OI-' || nextval('public.outside_invoice_no_seq')),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid references public.outside_clients(id) on delete set null,
  client_name text not null check (length(trim(client_name)) between 1 and 120),
  client_email text check (client_email is null or length(client_email) between 3 and 254),
  client_address text check (client_address is null or length(client_address) <= 400),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  subtotal numeric(12,2) not null default 0,
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 30),
  total numeric(12,2) not null default 0,
  due_date date,
  notes text check (notes is null or length(notes) <= 1000),
  status text not null default 'draft' check (status in ('draft','sent','paid','void')),
  sent_at timestamptz, paid_at timestamptz,
  paid_note text check (paid_note is null or length(paid_note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index outside_invoices_user on public.outside_invoices (user_id, created_at desc);
create index outside_invoices_client on public.outside_invoices (client_id);

alter table public.outside_clients enable row level security;
alter table public.outside_invoices enable row level security;
revoke all on public.outside_clients, public.outside_invoices from public, anon, authenticated;

-- Freelancers only: on at least one labor company's roster, not as in-house staff.
create or replace function public.outside_invoice_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (select 1 from public.labor_roster r where r.user_id = (select auth.uid()) and not r.staff) $$;

create or replace function public.outside_email_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or (length(p) <= 254 and p ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$') $$;

create or replace function public.outside_clients_mine() returns table(id uuid, name text, email text, address text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.email, c.address from public.outside_clients c
  where c.user_id = (select auth.uid()) and public.outside_invoice_allowed() order by lower(c.name) $$;

create or replace function public.outside_client_save(p_id uuid, p_name text, p_email text, p_address text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); nm text := nullif(trim(coalesce(p_name, '')), ''); em text := nullif(lower(trim(coalesce(p_email, ''))), '');
  ad text := nullif(trim(coalesce(p_address, '')), ''); cid uuid;
begin
  if not public.outside_invoice_allowed() then raise exception 'Only freelancers can invoice outside companies'; end if;
  if nm is null or length(nm) > 120 then raise exception 'Enter the company name (up to 120 characters)'; end if;
  if not public.outside_email_ok(em) then raise exception 'Enter one valid email address, or leave it blank'; end if;
  if ad is not null and length(ad) > 400 then raise exception 'Address is too long (400 characters at most)'; end if;
  if p_id is null then
    if (select count(*) from public.outside_clients where user_id = me) >= 200 then raise exception 'You can save up to 200 clients'; end if;
    insert into public.outside_clients (user_id, name, email, address) values (me, nm, em, ad) returning id into cid;
  else
    update public.outside_clients set name = nm, email = em, address = ad, updated_at = now() where id = p_id and user_id = me returning id into cid;
    if cid is null then raise exception 'Client not found'; end if;
  end if;
  return cid;
end $$;

create or replace function public.outside_client_delete(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.outside_invoice_allowed() then raise exception 'Only freelancers can invoice outside companies'; end if;
  -- Invoices keep their own copy of the client's name, email and address.
  delete from public.outside_clients where id = p_id and user_id = (select auth.uid());
  if not found then raise exception 'Client not found'; end if;
end $$;

-- Create or update a draft. Lines: 1 to 50 of {label, qty, rate}; amounts and totals are worked out here.
create or replace function public.outside_invoice_save(p_id uuid, p_client uuid, p_lines jsonb, p_tax numeric, p_due date, p_notes text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); c public.outside_clients; l jsonb; out jsonb := '[]'; lbl text; q numeric; r numeric; sub numeric := 0;
  tax numeric := round(coalesce(p_tax, 0), 2); iid uuid; nt text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if not public.outside_invoice_allowed() then raise exception 'Only freelancers can invoice outside companies'; end if;
  select * into c from public.outside_clients where id = p_client and user_id = me;
  if not found then raise exception 'Pick one of your clients'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 then raise exception 'Add at least one line'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'Up to 50 lines per invoice'; end if;
  if tax < 0 or tax > 30 then raise exception 'Tax must be between 0 and 30 percent'; end if;
  if nt is not null and length(nt) > 1000 then raise exception 'Notes are too long (1,000 characters at most)'; end if;
  if p_due is not null and (p_due < current_date - 365 or p_due > current_date + 730) then raise exception 'Pick a due date within the next two years'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    lbl := nullif(trim(coalesce(l ->> 'label', '')), '');
    begin q := (l ->> 'qty')::numeric; r := (l ->> 'rate')::numeric; exception when others then raise exception 'Each line needs a number for quantity and rate'; end;
    if lbl is null or length(lbl) > 200 then raise exception 'Each line needs a description (up to 200 characters)'; end if;
    if q is null or q <= 0 or q > 100000 then raise exception 'Quantity must be more than 0'; end if;
    if r is null or r < 0 or r > 1000000 then raise exception 'Rate must be between $0 and $1,000,000'; end if;
    out := out || jsonb_build_array(jsonb_build_object('label', lbl, 'qty', round(q, 2), 'rate', round(r, 2), 'amount', round(round(q, 2) * round(r, 2), 2)));
    sub := sub + round(round(q, 2) * round(r, 2), 2);
  end loop;
  if sub > 10000000 then raise exception 'Invoice total is too large'; end if;
  if p_id is null then
    if (select count(*) from public.outside_invoices where user_id = me and created_at > now() - interval '1 day') >= 50 then
      raise exception 'Daily limit reached: up to 50 new invoices a day';
    end if;
    insert into public.outside_invoices (user_id, client_id, client_name, client_email, client_address, lines, subtotal, tax_rate, total, due_date, notes)
      values (me, c.id, c.name, c.email, c.address, out, sub, tax, round(sub * (1 + tax / 100), 2), p_due, nt) returning id into iid;
  else
    update public.outside_invoices set client_id = c.id, client_name = c.name, client_email = c.email, client_address = c.address, lines = out,
        subtotal = sub, tax_rate = tax, total = round(sub * (1 + tax / 100), 2), due_date = p_due, notes = nt, updated_at = now()
      where id = p_id and user_id = me and status = 'draft' returning id into iid;
    if iid is null then raise exception 'Only drafts can be changed'; end if;
  end if;
  return iid;
end $$;

-- draft → sent; sent → paid (recorded) or void; paid → sent (undo); drafts can be deleted.
create or replace function public.outside_invoice_set(p_id uuid, p_status text, p_note text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); x public.outside_invoices;
begin
  if not public.outside_invoice_allowed() then raise exception 'Only freelancers can invoice outside companies'; end if;
  select * into x from public.outside_invoices where id = p_id and user_id = me for update;
  if not found then raise exception 'Invoice not found'; end if;
  if p_status = 'sent' and x.status = 'draft' then
    if x.total <= 0 then raise exception 'Add an amount before sending'; end if;
    update public.outside_invoices set status = 'sent', sent_at = now(), updated_at = now() where id = p_id;
  elsif p_status = 'paid' and x.status = 'sent' then
    update public.outside_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(coalesce(p_note, '')), 200), ''), updated_at = now() where id = p_id;
  elsif p_status = 'sent' and x.status = 'paid' then
    update public.outside_invoices set status = 'sent', paid_at = null, paid_note = null, updated_at = now() where id = p_id;
  elsif p_status = 'void' and x.status = 'sent' then
    update public.outside_invoices set status = 'void', updated_at = now() where id = p_id;
  elsif p_status = 'delete' and x.status = 'draft' then
    delete from public.outside_invoices where id = p_id;
  else
    raise exception 'That change isn''t possible for a % invoice', x.status;
  end if;
end $$;

create or replace function public.outside_invoices_mine() returns table(id uuid, number text, client_name text, total numeric, status text,
  due_date date, created_at timestamptz, sent_at timestamptz, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select x.id, x.number, x.client_name, x.total, x.status, x.due_date, x.created_at, x.sent_at, x.paid_at from public.outside_invoices x
  where x.user_id = (select auth.uid()) and public.outside_invoice_allowed() order by x.created_at desc limit 200 $$;

create or replace function public.outside_invoice_get(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(x) - 'user_id' from public.outside_invoices x where x.id = p_id and x.user_id = (select auth.uid()) and public.outside_invoice_allowed() $$;

revoke execute on function public.outside_invoice_allowed(), public.outside_email_ok(text), public.outside_clients_mine(),
  public.outside_client_save(uuid, text, text, text), public.outside_client_delete(uuid), public.outside_invoice_save(uuid, uuid, jsonb, numeric, date, text),
  public.outside_invoice_set(uuid, text, text), public.outside_invoices_mine(), public.outside_invoice_get(uuid) from public, anon, authenticated;
grant execute on function public.outside_invoice_allowed(), public.outside_clients_mine(), public.outside_client_save(uuid, text, text, text),
  public.outside_client_delete(uuid), public.outside_invoice_save(uuid, uuid, jsonb, numeric, date, text), public.outside_invoice_set(uuid, text, text),
  public.outside_invoices_mine(), public.outside_invoice_get(uuid) to authenticated;

-- Email this invoice / private link: outside invoices too (their sender only, never drafts).
alter table public.invoice_shares drop constraint invoice_shares_kind_check;
alter table public.invoice_shares add constraint invoice_shares_kind_check check (kind in ('client','labor','crew','outside'));

create or replace function public.invoice_share_sender_ok(p_kind text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_event uuid; v_org uuid; v_user uuid; v_status text;
begin
  if (select auth.uid()) is null or p_id is null then return false; end if;
  if p_kind = 'client' then
    select i.event_id, e.production_org, i.status into v_event, v_org, v_status
      from public.invoices i join public.events e on e.id = i.event_id where i.id = p_id;
    return coalesce(v_status in ('sent','paid') and public.event_role(v_event) = 'production'
      and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'labor' then
    select labor_org, status into v_org, v_status from public.labor_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'crew' then
    select user_id, status into v_user, v_status from public.crew_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and v_user = (select auth.uid()), false);
  elsif p_kind = 'outside' then
    select user_id, status into v_user, v_status from public.outside_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and v_user = (select auth.uid()), false);
  end if;
  return false;
end $$;

create or replace function public.invoice_share_doc(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb;
begin
  if p_kind = 'client' then
    select jsonb_build_object('kind', 'client', 'invoice_kind', i.kind, 'number', i.number, 'status', i.status, 'lines', i.lines,
        'subtotal', i.subtotal, 'tax_rate', i.tax_rate, 'total', i.total, 'due_date', i.due_date, 'notes', i.notes,
        'issued', coalesce(i.sent_at, i.created_at), 'paid_at', i.paid_at, 'show', e.name, 'show_start', e.start_date, 'show_end', e.end_date,
        'from', coalesce(po.name, 'Production company'), 'to', coalesce(pl.name, 'Client'))
      into d from public.invoices i join public.events e on e.id = i.event_id
      left join public.orgs po on po.id = e.production_org left join public.orgs pl on pl.id = e.planner_org
      where i.id = p_id and i.status <> 'draft';
  elsif p_kind = 'labor' then
    select jsonb_build_object('kind', 'labor', 'number', li.number, 'status', li.status, 'lines', li.lines, 'subtotal', li.total, 'tax_rate', 0,
        'total', li.total, 'due_date', li.due_date, 'notes', li.notes, 'issued', li.created_at, 'paid_at', li.paid_at, 'show', e.name,
        'from', coalesce(lo.name, 'Labor company'), 'to', coalesce(po.name, 'Production company'))
      into d from public.labor_invoices li left join public.events e on e.id = li.event_id
      left join public.orgs lo on lo.id = li.labor_org left join public.orgs po on po.id = li.production_org
      where li.id = p_id;
  elsif p_kind = 'crew' then
    select jsonb_build_object('kind', 'crew', 'number', c.number, 'status', c.status, 'lines', c.lines, 'subtotal', c.total, 'tax_rate', 0,
        'total', c.total, 'due_date', null, 'notes', c.notes, 'issued', c.created_at, 'paid_at', c.paid_at,
        'from', coalesce(nullif(p.full_name, ''), 'Crew member'), 'to', coalesce(lo.name, 'Labor company'))
      into d from public.crew_invoices c left join public.profiles p on p.id = c.user_id left join public.orgs lo on lo.id = c.labor_org
      where c.id = p_id;
  elsif p_kind = 'outside' then
    select jsonb_build_object('kind', 'outside', 'number', x.number, 'status', x.status, 'lines', x.lines, 'subtotal', x.subtotal,
        'tax_rate', x.tax_rate, 'total', x.total, 'due_date', x.due_date, 'notes', x.notes, 'issued', coalesce(x.sent_at, x.created_at),
        'paid_at', x.paid_at, 'from', coalesce(nullif(p.full_name, ''), 'Crew member'), 'to', x.client_name, 'to_address', x.client_address)
      into d from public.outside_invoices x left join public.profiles p on p.id = x.user_id
      where x.id = p_id and x.status <> 'draft';
  end if;
  return d;
end $$;

commit;
