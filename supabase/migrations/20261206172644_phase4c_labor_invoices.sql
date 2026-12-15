-- Phase 4c: hours to invoices for outside labor companies.
-- * Bill rates: each outside labor company keeps a rate per position (per hour, optional minimum hours per shift).
--   Only that company sees its rate card.
-- * A labor company builds an invoice to the production company from approved worked hours on a show:
--   billable hours (at least the minimum) x rate, rates can be adjusted per line, plus up to 3 extra lines.
--   A shift can be on only one open invoice.
-- * The production company's admins and labor coordinators see it, and record it paid (payment happens outside the app).
--   Planners never see labor invoices. In-house crew keep using crew invoices (they already come from approved hours).

create table public.labor_bill_rates (
  id uuid primary key default gen_random_uuid(),
  labor_org uuid not null references public.orgs(id) on delete cascade,
  position text not null check (length(trim(position)) between 1 and 120),
  rate numeric(10,2) not null check (rate > 0 and rate < 100000),
  min_hours numeric(4,1) check (min_hours is null or (min_hours > 0 and min_hours <= 24)),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);
create unique index labor_bill_rates_pos on public.labor_bill_rates (labor_org, lower(trim(position)));
create index labor_bill_rates_updated_by on public.labor_bill_rates (updated_by);
alter table public.labor_bill_rates enable row level security;
create policy labor_bill_rates_select on public.labor_bill_rates for select to authenticated using (public.is_member(labor_org));
revoke all on public.labor_bill_rates from anon, public;
revoke insert, update, delete, truncate on public.labor_bill_rates from authenticated;
grant select on public.labor_bill_rates to authenticated;

create sequence if not exists public.labor_invoice_no_seq start 301;
create table public.labor_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('LI-' || nextval('public.labor_invoice_no_seq')),
  event_id uuid not null references public.events(id) on delete cascade,
  labor_org uuid not null references public.orgs(id) on delete cascade,
  production_org uuid not null references public.orgs(id) on delete cascade,
  lines jsonb not null,
  total numeric(12,2) not null,
  notes text check (notes is null or length(notes) <= 1000),
  due_date date,
  status text not null default 'sent' check (status in ('sent','paid','void')),
  paid_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index labor_invoices_event on public.labor_invoices (event_id);
create index labor_invoices_labor on public.labor_invoices (labor_org, created_at desc);
create index labor_invoices_prod on public.labor_invoices (production_org, created_at desc);
create index labor_invoices_created_by on public.labor_invoices (created_by);
alter table public.labor_invoices enable row level security;
create policy labor_invoices_select on public.labor_invoices for select to authenticated
  using (public.is_member(labor_org) or public.is_labor_coordinator(production_org));
revoke all on public.labor_invoices from anon, public;
revoke insert, update, delete, truncate on public.labor_invoices from authenticated;
grant select on public.labor_invoices to authenticated;

-- ---------- rate card ----------
create or replace function public.set_bill_rate(p_org uuid, p_position text, p_rate numeric, p_min numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.orgs where id = p_org and kind = 'labor') or not public.is_org_admin(p_org) then
    raise exception 'Only a labor company admin can set bill rates'; end if;
  if nullif(trim(p_position), '') is null then raise exception 'Enter the position'; end if;
  if coalesce(p_rate, 0) <= 0 then
    -- an empty rate takes the position off the rate card (soft delete)
    update public.labor_bill_rates set removed_at = now(), updated_by = auth.uid(), updated_at = now()
      where labor_org = p_org and lower(trim(position)) = lower(trim(p_position)) and removed_at is null;
    return;
  end if;
  insert into public.labor_bill_rates (labor_org, position, rate, min_hours, updated_by)
  values (p_org, left(trim(p_position), 120), round(p_rate, 2), nullif(p_min, 0), auth.uid())
  on conflict (labor_org, lower(trim(position))) do update set position = excluded.position, rate = excluded.rate, min_hours = excluded.min_hours, updated_by = excluded.updated_by, updated_at = now(), removed_at = null;
end $$;

-- ---------- what can be billed ----------
-- Approved shifts on a show, for outside labor companies the caller works for, not yet on an open labor invoice.
create or replace function public.labor_billable(p_event uuid)
returns table(offer_id uuid, labor_org uuid, labor_name text, work_date date, job_position text, crew_name text, hours numeric, bill_hours numeric, rate numeric, amount numeric)
language sql stable security definer set search_path = '' as $$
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
    and not exists (select 1 from public.labor_invoices i, jsonb_array_elements(i.lines) l
      where i.status <> 'void' and i.event_id = p_event and l->>'offer_id' = o.id::text)
  order by r.work_date, r.position, p.full_name;
$$;

-- ---------- labor company sends ----------
-- p_lines: [{"offer_id": "...", "rate": 65}]   p_extra: [{"label": "Parking", "amount": 40}]
create or replace function public.create_labor_invoice(p_event uuid, p_labor uuid, p_lines jsonb, p_extra jsonb, p_notes text, p_due date) returns uuid
language plpgsql security definer set search_path = '' as $$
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
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, 'labor_invoice', left((select name from public.orgs where id = p_labor) || ' sent an invoice for ' || e.name || ': $' || to_char(tot, 'FM999,999,990.00'), 240), '/billing'
  from public.memberships m where m.org_id = e.production_org and (m.role = 'admin' or m.department = 'labor') and m.user_id is distinct from auth.uid();
  return iid;
end $$;

create or replace function public.set_labor_invoice(p_invoice uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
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
    insert into public.notifications (user_id, event_id, kind, title, link)
    select m.user_id, i.event_id, 'labor_invoice_void', i.number || ' for ' || ev || ' was voided', '/billing'
    from public.memberships m where m.org_id = i.production_org and (m.role = 'admin' or m.department = 'labor');
  else
    raise exception 'Unknown status';
  end if;
end $$;

-- ---------- to-dos ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('labor_bill' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''labor_bill'', ''Bill for approved hours: '' || e.name, e.name, ''/events/'' || e.id || ''/bill'', coalesce(e.end_date, e.start_date)
    from public.events e, me
    where coalesce(e.end_date, e.start_date) < me.today and exists (
      select 1 from public.offers o join public.worked_hours w on w.offer_id = o.id and w.status = ''approved''
        join public.staffing_requests r on r.id = o.request_id join public.orgs lo on lo.id = r.labor_org and lo.kind = ''labor''
      where o.event_id = e.id and public.is_org_admin(r.labor_org)
        and not exists (select 1 from public.labor_invoices i, jsonb_array_elements(i.lines) l
          where i.status <> ''void'' and i.event_id = e.id and l->>''offer_id'' = o.id::text))
  union all
  select ''labor_invoice_pay'', ''Labor invoice to pay: '' || i.number, e.name, ''/billing'', i.due_date
    from public.labor_invoices i join public.events e on e.id = i.event_id, me
    where i.status = ''sent'' and public.is_labor_coordinator(i.production_org)
\1order by 5 nulls last');
    if position('labor_bill' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

revoke execute on function public.set_bill_rate(uuid, text, numeric, numeric), public.labor_billable(uuid),
  public.create_labor_invoice(uuid, uuid, jsonb, jsonb, text, date), public.set_labor_invoice(uuid, text, text) from public, anon;
grant execute on function public.set_bill_rate(uuid, text, numeric, numeric), public.labor_billable(uuid),
  public.create_labor_invoice(uuid, uuid, jsonb, jsonb, text, date), public.set_labor_invoice(uuid, text, text) to authenticated;
