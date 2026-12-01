-- History (past shows with post-event notes) and crew invoices (freelancer bills the labor company for approved hours).
create table if not exists public.show_notes (
  event_id uuid not null references public.events on delete cascade,
  author uuid not null references auth.users on delete cascade,
  went_well text check (length(went_well) <= 2000),
  improve text check (length(improve) <= 2000),
  remember text check (length(remember) <= 2000),
  shared boolean not null default false,
  share_org uuid references public.orgs on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, author)
);
alter table public.show_notes enable row level security;
-- Private by default. Shared notes go to the author's company, or for crew, to the labor company that booked them.
create policy show_notes_select on public.show_notes for select to authenticated using (
  author = auth.uid() or (shared and share_org is not null and public.is_member(share_org)));

create or replace function public.history_shows()
returns table (event_id uuid, name text, venue text, city text, start_date date, end_date date, my_role text, positions text, my_note boolean, shared_notes int)
language sql stable security definer set search_path = '' as $$
  select e.id, e.name, e.venue, e.city, e.start_date, e.end_date, public.event_role(e.id),
    (select string_agg(r.position, ', ') from public.offers o join public.staffing_requests r on r.id = o.request_id
      where o.event_id = e.id and o.freelancer_id = auth.uid() and o.status = 'confirmed'),
    exists (select 1 from public.show_notes n where n.event_id = e.id and n.author = auth.uid()),
    (select count(*)::int from public.show_notes n where n.event_id = e.id and n.author <> auth.uid() and n.shared and public.is_member(n.share_org))
  from public.events e
  where e.end_date < public.pilot_today() and public.event_role(e.id) is not null
    and (public.event_role(e.id) <> 'freelancer' or exists (select 1 from public.offers o where o.event_id = e.id and o.freelancer_id = auth.uid() and o.status = 'confirmed'))
  order by e.end_date desc;
$$;

create or replace function public.save_show_note(p_event uuid, p_well text, p_improve text, p_remember text, p_shared boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_role text := public.event_role(p_event); org uuid; e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or v_role is null or (v_role = 'freelancer' and not exists (select 1 from public.offers o where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed')) then raise exception 'You did not work this show'; end if;
  if e.end_date >= public.pilot_today() then raise exception 'Notes open after the show ends'; end if;
  org := case v_role when 'planner' then e.planner_org when 'production' then e.production_org when 'labor' then e.labor_org
    else (select r.labor_org from public.offers o join public.staffing_requests r on r.id = o.request_id
          where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed' limit 1) end;
  insert into public.show_notes (event_id, author, went_well, improve, remember, shared, share_org, updated_at)
  values (p_event, auth.uid(), nullif(left(trim(p_well), 2000), ''), nullif(left(trim(p_improve), 2000), ''), nullif(left(trim(p_remember), 2000), ''), coalesce(p_shared, false), org, now())
  on conflict (event_id, author) do update set went_well = excluded.went_well, improve = excluded.improve, remember = excluded.remember,
    shared = excluded.shared, share_org = excluded.share_org, updated_at = now();
end $$;

create or replace function public.shared_show_notes(p_event uuid)
returns table (author_name text, went_well text, improve text, remember text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name, n.went_well, n.improve, n.remember, n.updated_at from public.show_notes n join public.profiles p on p.id = n.author
  where n.event_id = p_event and n.author <> auth.uid() and n.shared and public.is_member(n.share_org) order by n.updated_at desc;
$$;

create sequence if not exists public.crew_invoice_no_seq start 501;
create table if not exists public.crew_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('CI-' || nextval('public.crew_invoice_no_seq')),
  user_id uuid not null references auth.users on delete cascade,
  labor_org uuid not null references public.orgs on delete cascade,
  lines jsonb not null default '[]',
  total numeric(12,2) not null default 0,
  notes text check (length(notes) <= 1000),
  status text not null default 'sent' check (status in ('sent','paid','void')),
  paid_note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table public.crew_invoices enable row level security;
create policy crew_invoices_select on public.crew_invoices for select to authenticated using (user_id = auth.uid() or public.is_member(labor_org));

create table if not exists public.crew_invoice_items (
  offer_id uuid primary key references public.offers on delete cascade,
  invoice_id uuid not null references public.crew_invoices on delete cascade
);
alter table public.crew_invoice_items enable row level security;
create policy crew_invoice_items_select on public.crew_invoice_items for select to authenticated using (
  exists (select 1 from public.crew_invoices i where i.id = crew_invoice_items.invoice_id and (i.user_id = auth.uid() or public.is_member(i.labor_org))));

-- Approved hours a freelancer hasn't billed yet (a voided invoice frees its hours again).
create or replace function public.billable_hours()
returns table (offer_id uuid, labor_org uuid, labor_name text, event_name text, job_position text, work_date date, hours numeric, rate numeric, amount numeric)
language sql stable security definer set search_path = '' as $$
  select o.id, r.labor_org, l.name, e.name, r.position, r.work_date, w.hours, p.pay_rate, round(w.hours * p.pay_rate, 2)
  from public.offers o join public.worked_hours w on w.offer_id = o.id and w.status = 'approved'
  join public.offer_pay p on p.offer_id = o.id
  join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id join public.orgs l on l.id = r.labor_org
  where o.freelancer_id = auth.uid()
    and not exists (select 1 from public.crew_invoice_items i join public.crew_invoices c on c.id = i.invoice_id where i.offer_id = o.id and c.status <> 'void')
  order by r.work_date;
$$;

create or replace function public.create_crew_invoice(p_offers uuid[], p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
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
  perform public.notify_org(org, null, 'crew_invoice', coalesce((select full_name from public.profiles where id = auth.uid()), 'Crew') || ' sent an invoice for $' || to_char(tot, 'FM999,990.00'), '/billing');
  return iid;
end $$;

create or replace function public.set_crew_invoice(p_invoice uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.crew_invoices;
begin
  select * into i from public.crew_invoices where id = p_invoice for update;
  if i.id is null then raise exception 'Invoice not found'; end if;
  if p_status = 'paid' then
    if not public.is_member(i.labor_org) then raise exception 'Only the labor company can record payment'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be marked paid'; end if;
    update public.crew_invoices set status = 'paid', paid_at = now(), paid_note = nullif(left(trim(p_note), 200), '') where id = p_invoice;
    perform public.notify_user(i.user_id, null, 'crew_paid', i.number || ' was recorded as paid', '/invoices');
  elsif p_status = 'void' then
    if i.user_id <> auth.uid() then raise exception 'Only the sender can void this invoice'; end if;
    if i.status <> 'sent' then raise exception 'Only open invoices can be voided'; end if;
    update public.crew_invoices set status = 'void' where id = p_invoice;
  else raise exception 'Unknown status'; end if;
end $$;

create or replace function public.crew_invoice_senders(p_org uuid)
returns table (user_id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select distinct p.id, p.full_name from public.crew_invoices i join public.profiles p on p.id = i.user_id where i.labor_org = p_org and public.is_member(p_org);
$$;

revoke execute on function public.history_shows(), public.save_show_note(uuid, text, text, text, boolean), public.shared_show_notes(uuid), public.billable_hours(),
  public.create_crew_invoice(uuid[], text), public.set_crew_invoice(uuid, text, text), public.crew_invoice_senders(uuid) from public, anon;
grant execute on function public.history_shows(), public.save_show_note(uuid, text, text, text, boolean), public.shared_show_notes(uuid), public.billable_hours(),
  public.create_crew_invoice(uuid[], text), public.set_crew_invoice(uuid, text, text), public.crew_invoice_senders(uuid) to authenticated;
