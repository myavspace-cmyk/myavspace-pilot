-- Client quotes and invoices for labor and production companies (owner request 2027-01-01: "similar to how we quote
-- and invoice"). Crew lines grouped by day, a coordination fee, a deposit, and printable quote and invoice documents.
-- * Who: admins of a labor or production company, their own company only. Nobody else can read or write any of it.
-- * Totals are worked out here, never trusted from the app. Amount = people x (rate + overtime hours x 1.5 x rate/hours).
-- * Draft -> sent -> accepted (quotes) or paid (invoices, recorded only: no money moves) or void. Only drafts change.
-- * Company details and payment instructions are copied onto a document when it is sent, so later edits don't alter it.
-- New tables and functions only; existing quotes, invoices and functions are untouched.
-- Rollback: supabase/rollback/20270102011500_client_quotes_invoices_rollback.sql
begin;

create table public.client_doc_settings (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  info jsonb not null default '{}' check (jsonb_typeof(info) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now());

create table public.client_docs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  kind text not null check (kind in ('quote','invoice')),
  number text not null,
  rev int not null default 1,
  status text not null default 'draft' check (status in ('draft','sent','accepted','paid','void')),
  client_name text not null check (length(client_name) between 1 and 120),
  head jsonb not null default '{}' check (jsonb_typeof(head) = 'object'),
  days jsonb not null default '[]' check (jsonb_typeof(days) = 'array'),
  show_names boolean not null default false,
  issued date not null,
  due_date date,
  fee_pct numeric(5,2) not null default 0 check (fee_pct between 0 and 100),
  deposit_pct numeric(5,2) not null default 0 check (deposit_pct between 0 and 100),
  deposit_received numeric(12,2) not null default 0 check (deposit_received >= 0),
  subtotal numeric(12,2) not null default 0,
  fee numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  notes text check (notes is null or length(notes) <= 2000),
  company jsonb,
  source_id uuid references public.client_docs(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz, paid_at timestamptz, removed_at timestamptz,
  unique (org_id, kind, number));
create index client_docs_org on public.client_docs (org_id, created_at desc);
create index client_docs_source on public.client_docs (source_id);
create index client_docs_created_by on public.client_docs (created_by);
create index client_doc_settings_updated_by on public.client_doc_settings (updated_by);

alter table public.client_doc_settings enable row level security;
alter table public.client_docs enable row level security;
revoke all on public.client_doc_settings, public.client_docs from public, anon, authenticated;

create function public.client_docs_allowed(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_org_admin(p_org), false)
    and exists (select 1 from public.orgs where id = p_org and kind in ('labor','production')) $$;

-- A number typed in a form: blank is the default, anything else must be a plain number in range.
create function public.client_doc_num(p text, p_default numeric, p_max numeric, p_what text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare t text := trim(coalesce(p, '')); n numeric;
begin
  if t = '' then return p_default; end if;
  if t !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then raise exception '% must be a number, like 10 or 450.00', p_what; end if;
  n := t::numeric;
  if n > p_max then raise exception '% can''t be more than %', p_what, p_max; end if;
  return n;
end $$;

create function public.client_doc_date(p text, p_what text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if trim(coalesce(p, '')) = '' then return null; end if;
  if p !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '% isn''t a valid date', p_what; end if;
  return make_date(left(p, 4)::int, substr(p, 6, 2)::int, right(p, 2)::int);
exception when datetime_field_overflow then raise exception '% isn''t a valid date', p_what;
end $$;

create function public.client_doc_days(p_days jsonb, out clean jsonb, out subtotal numeric)
language plpgsql immutable set search_path = '' as $$
declare d jsonb; r jsonb; rows jsonb; n int := 0; q numeric; h numeric; o numeric; rt numeric; amt numeric; ds numeric; pos text; ttl text;
begin
  clean := '[]'; subtotal := 0;
  if p_days is null or jsonb_typeof(p_days) <> 'array' then raise exception 'Add at least one day'; end if;
  if jsonb_array_length(p_days) > 31 then raise exception 'Up to 31 days on one document'; end if;
  for d in select value from jsonb_array_elements(p_days) loop
    rows := '[]'; ds := 0; ttl := left(trim(coalesce(d ->> 'title', '')), 120);
    if jsonb_typeof(d -> 'rows') is distinct from 'array' then continue; end if;
    for r in select value from jsonb_array_elements(d -> 'rows') loop
      pos := left(trim(coalesce(r ->> 'position', '')), 120);
      if pos = '' and trim(coalesce(r ->> 'rate', '')) = '' then continue; end if;
      if pos = '' then raise exception 'Every line with a rate needs a position'; end if;
      n := n + 1;
      if n > 500 then raise exception 'Up to 500 lines on one document'; end if;
      q := public.client_doc_num(r ->> 'qty', 1, 999, 'Quantity for ' || pos);
      h := public.client_doc_num(r ->> 'hrs', 0, 24, 'Hours for ' || pos);
      o := public.client_doc_num(r ->> 'ot', 0, 24, 'Overtime for ' || pos);
      rt := public.client_doc_num(r ->> 'rate', null, 999999, 'Rate for ' || pos);
      if rt is null then raise exception 'Enter a rate for %', pos; end if;
      if q <= 0 then raise exception 'Quantity for % must be more than 0', pos; end if;
      if o > 0 and h <= 0 then raise exception 'Enter the regular hours for % so overtime can be worked out', pos; end if;
      amt := round(q * (rt + case when o > 0 then o * 1.5 * rt / h else 0 end), 2);
      rows := rows || jsonb_build_array(jsonb_build_object('area', left(trim(coalesce(r ->> 'area', '')), 40), 'position', pos,
        'tech', left(trim(coalesce(r ->> 'tech', '')), 120), 'call', left(trim(coalesce(r ->> 'call', '')), 60),
        'qty', q, 'hrs', h, 'ot', o, 'rate', rt, 'amount', amt));
      ds := ds + amt;
    end loop;
    if jsonb_array_length(rows) > 0 then
      clean := clean || jsonb_build_array(jsonb_build_object('title', ttl, 'rows', rows, 'subtotal', ds));
      subtotal := subtotal + ds;
    end if;
  end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'Add at least one line with a position and a rate'; end if;
end $$;

create function public.client_doc_settings_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.client_docs_allowed(p_org) then return null; end if;
  return coalesce((select info from public.client_doc_settings where org_id = p_org), '{}'::jsonb)
    || jsonb_build_object('name', (select name from public.orgs where id = p_org));
end $$;

create function public.client_doc_settings_save(p_org uuid, p_info jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare c text := lower(trim(coalesce(p_info ->> 'color', ''))); v jsonb; k text;
begin
  if not public.client_docs_allowed(p_org) then raise exception 'Only a company admin can change these settings'; end if;
  if c <> '' and c !~ '^#[0-9a-f]{6}$' then raise exception 'Pick a valid color'; end if;
  v := jsonb_build_object('color', c,
    'fee_pct', public.client_doc_num(p_info ->> 'fee_pct', 0, 100, 'Fee'),
    'deposit_pct', public.client_doc_num(p_info ->> 'deposit_pct', 0, 100, 'Deposit'),
    'terms_days', trunc(public.client_doc_num(p_info ->> 'terms_days', 30, 365, 'Payment terms')));
  foreach k in array array['tagline','contact','fee_label','footer'] loop
    v := v || jsonb_build_object(k, left(trim(coalesce(p_info ->> k, '')), 200)); end loop;
  foreach k in array array['scope_notes','deposit_pay','final_pay'] loop
    v := v || jsonb_build_object(k, left(trim(coalesce(p_info ->> k, '')), 2000)); end loop;
  insert into public.client_doc_settings (org_id, info, updated_by) values (p_org, v, (select auth.uid()))
  on conflict (org_id) do update set info = excluded.info, updated_by = excluded.updated_by, updated_at = now();
end $$;

create function public.client_docs_list(p_org uuid) returns table(id uuid, kind text, number text, rev int, status text, client_name text,
  event text, issued date, due_date date, total numeric, balance numeric)
language sql stable security definer set search_path = '' as $$
  select d.id, d.kind, d.number, d.rev, d.status, d.client_name, d.head ->> 'event', d.issued, d.due_date, d.total, d.total - d.deposit_received
  from public.client_docs d where d.org_id = p_org and d.removed_at is null and public.client_docs_allowed(p_org)
  order by d.created_at desc limit 500 $$;

create function public.client_doc_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.client_docs;
begin
  select * into d from public.client_docs where id = p_id and removed_at is null;
  if d.id is null or not public.client_docs_allowed(d.org_id) then return null; end if;
  return to_jsonb(d) - 'created_by' - 'removed_at' || jsonb_build_object('company', coalesce(d.company, public.client_doc_settings_get(d.org_id)));
end $$;

create function public.client_doc_number(p_org uuid, p_kind text) returns text
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('client_doc:' || p_org::text || p_kind));
  return case p_kind when 'quote' then 'Q-' else 'INV-' end || (1001 + (select count(*) from public.client_docs where org_id = p_org and kind = p_kind));
end $$;

create function public.client_doc_save(p_id uuid, p_org uuid, p_kind text, p_doc jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare d public.client_docs; m record; h jsonb := '{}'; k text; cn text := left(trim(coalesce(p_doc ->> 'client_name', '')), 120);
  f numeric; dp numeric; dr numeric; iss date; du date; v_fee numeric; tot numeric; nt text := nullif(left(trim(coalesce(p_doc ->> 'notes', '')), 2000), ''); v_org uuid := p_org; rid uuid;
begin
  if p_id is not null then
    select * into d from public.client_docs where id = p_id and removed_at is null for update;
    if d.id is null or not public.client_docs_allowed(d.org_id) then raise exception 'Not found'; end if;
    if d.status <> 'draft' then raise exception 'Only drafts can be edited'; end if;
    v_org := d.org_id;
  else
    if not public.client_docs_allowed(p_org) then raise exception 'Only a company admin can write quotes and invoices'; end if;
    if p_kind is null or p_kind not in ('quote','invoice') then raise exception 'Unknown document type'; end if;
  end if;
  if cn = '' then raise exception 'Enter the client''s name'; end if;
  foreach k in array array['contact','event','venue','dates','onsite','job','coordinator','labor_order'] loop
    h := h || jsonb_build_object(k, left(trim(coalesce(p_doc -> 'head' ->> k, '')), 200)); end loop;
  select * into m from public.client_doc_days(p_doc -> 'days');
  f := public.client_doc_num(p_doc ->> 'fee_pct', 0, 100, 'Fee');
  dp := public.client_doc_num(p_doc ->> 'deposit_pct', 0, 100, 'Deposit');
  dr := public.client_doc_num(p_doc ->> 'deposit_received', 0, 99999999, 'Deposit received');
  iss := coalesce(public.client_doc_date(p_doc ->> 'issued', 'Issue date'), public.pilot_today());
  du := public.client_doc_date(p_doc ->> 'due_date', 'Due date');
  if du < iss then raise exception 'The due date is before the issue date'; end if;
  v_fee := round(m.subtotal * f / 100, 2); tot := m.subtotal + v_fee;
  if tot > 99999999 then raise exception 'The total is too large'; end if;
  if dr > tot then raise exception 'The deposit received is more than the total'; end if;
  if p_id is null then
    insert into public.client_docs (org_id, kind, number, client_name, issued, created_by)
      values (v_org, p_kind, public.client_doc_number(v_org, p_kind), cn, iss, (select auth.uid())) returning id into rid;
  else rid := p_id; end if;
  update public.client_docs set client_name = cn, head = h, days = m.clean, show_names = coalesce(p_doc ->> 'show_names', '') = 'true', issued = iss, due_date = du,
    fee_pct = f, deposit_pct = dp, deposit_received = dr, subtotal = m.subtotal, fee = v_fee, total = tot, notes = nt, updated_at = now() where id = rid;
  return rid;
end $$;

create function public.client_doc_set(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare d public.client_docs;
begin
  select * into d from public.client_docs where id = p_id and removed_at is null for update;
  if d.id is null or not public.client_docs_allowed(d.org_id) then raise exception 'Not found'; end if;
  if p_status = 'remove' and d.status = 'draft' then
    update public.client_docs set removed_at = now() where id = p_id;
  elsif p_status = 'sent' and d.status = 'draft' then
    update public.client_docs set status = 'sent', sent_at = now(), company = public.client_doc_settings_get(d.org_id), updated_at = now() where id = p_id;
  elsif p_status = 'draft' and d.kind = 'quote' and d.status = 'sent' then
    update public.client_docs set status = 'draft', rev = rev + 1, company = null, updated_at = now() where id = p_id;
  elsif p_status = 'accepted' and d.kind = 'quote' and d.status = 'sent' then
    update public.client_docs set status = 'accepted', updated_at = now() where id = p_id;
  elsif p_status = 'paid' and d.kind = 'invoice' and d.status = 'sent' then
    update public.client_docs set status = 'paid', paid_at = now(), updated_at = now() where id = p_id;
  elsif p_status = 'sent' and d.status in ('paid','accepted') then
    update public.client_docs set status = 'sent', paid_at = null, updated_at = now() where id = p_id;
  elsif p_status = 'void' and d.status in ('sent','accepted') then
    update public.client_docs set status = 'void', updated_at = now() where id = p_id;
  else raise exception 'That change isn''t possible for this document';
  end if;
end $$;

-- A new draft from an existing one: quote to invoice, or a copy for a repeat client. No deposit is assumed received.
create function public.client_doc_copy(p_id uuid, p_kind text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare d public.client_docs; rid uuid; t date := public.pilot_today(); net int;
begin
  select * into d from public.client_docs where id = p_id and removed_at is null;
  if d.id is null or not public.client_docs_allowed(d.org_id) then raise exception 'Not found'; end if;
  if p_kind is null or p_kind not in ('quote','invoice') then raise exception 'Unknown document type'; end if;
  net := coalesce((select (info ->> 'terms_days')::int from public.client_doc_settings where org_id = d.org_id), 30);
  insert into public.client_docs (org_id, kind, number, client_name, head, days, show_names, issued, due_date, fee_pct, deposit_pct, subtotal, fee, total, notes, source_id, created_by)
  values (d.org_id, p_kind, public.client_doc_number(d.org_id, p_kind), d.client_name, d.head, d.days, d.show_names, t, case when p_kind = 'invoice' then t + net end,
    d.fee_pct, d.deposit_pct, d.subtotal, d.fee, d.total, d.notes, d.id, (select auth.uid())) returning id into rid;
  return rid;
end $$;

revoke execute on function public.client_docs_allowed(uuid), public.client_doc_num(text, numeric, numeric, text), public.client_doc_date(text, text),
  public.client_doc_days(jsonb), public.client_doc_settings_get(uuid), public.client_doc_settings_save(uuid, jsonb), public.client_docs_list(uuid),
  public.client_doc_get(uuid), public.client_doc_number(uuid, text), public.client_doc_save(uuid, uuid, text, jsonb), public.client_doc_set(uuid, text),
  public.client_doc_copy(uuid, text) from public, anon, authenticated;
grant execute on function public.client_doc_settings_get(uuid), public.client_doc_settings_save(uuid, jsonb), public.client_docs_list(uuid),
  public.client_doc_get(uuid), public.client_doc_save(uuid, uuid, text, jsonb), public.client_doc_set(uuid, text), public.client_doc_copy(uuid, text) to authenticated;
commit;
