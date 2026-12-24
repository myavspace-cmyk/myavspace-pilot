-- Phase 3: rental requests between AV companies.
-- * A production company opts in with "We rent gear" (company admin). Only those companies can receive rental requests.
-- * The warehouse manager (or a company admin) of the renting company sends a request from a show's shortages
--   to one or more rental companies. Dates are the show's gear hold window (prep and return days included).
-- * Each rental company quotes one total with a note, or declines. The renter accepts one quote; the others are closed.
-- * The rental company marks the order delivered, then returned.
-- * Accepted rentals count toward the show's availability, so a covered shortage disappears.
-- Access: the renter's office staff see their requests and every answer; a rental company's office staff see only
-- the requests sent to them and their own answer. In-house technicians, labor companies and planners see nothing.
-- Billing stays off: a quote total is a number only; nothing is charged.

-- ---------- opt in ----------
alter table public.orgs
  add column if not exists rents_gear boolean not null default false,
  add column if not exists rental_note text check (rental_note is null or length(rental_note) <= 400);

create or replace function public.set_org_rentals(p_org uuid, p_on boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) or not exists (select 1 from public.orgs where id = p_org and kind = 'production') then
    raise exception 'Only a production company admin can change this';
  end if;
  update public.orgs set rents_gear = coalesce(p_on, false), rental_note = nullif(left(trim(p_note), 400), '') where id = p_org;
end $$;

-- ---------- tables ----------
create table public.rental_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  renter_org uuid not null references public.orgs(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  venue text, city text,
  start_date date not null,
  end_date date not null,
  note text check (note is null or length(note) <= 1000),
  status text not null default 'open' check (status in ('open','booked','done','closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index rental_requests_event on public.rental_requests (event_id);
create index rental_requests_renter on public.rental_requests (renter_org, created_at desc);
create index rental_requests_created_by on public.rental_requests (created_by);

create table public.rental_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.rental_requests(id) on delete cascade,
  item_id uuid references public.inventory_items(id) on delete set null,  -- the renter's own item it stands in for, if any
  label text not null check (length(trim(label)) between 1 and 200),
  qty int not null check (qty > 0 and qty <= 10000),
  position int not null default 0
);
create index rental_request_lines_request on public.rental_request_lines (request_id, position);
create index rental_request_lines_item on public.rental_request_lines (item_id);

create table public.rental_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.rental_requests(id) on delete cascade,
  vendor_org uuid not null references public.orgs(id) on delete cascade,
  status text not null default 'requested'
    check (status in ('requested','quoted','declined','accepted','not_selected','withdrawn','cancelled','delivered','returned')),
  quote_total numeric(12,2),
  quote_note text,
  decline_reason text,
  responded_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  unique (request_id, vendor_org)
);
create index rental_offers_vendor on public.rental_offers (vendor_org, created_at desc);

-- ---------- access (reads through RLS; all writes through the functions below) ----------
alter table public.rental_requests enable row level security;
alter table public.rental_request_lines enable row level security;
alter table public.rental_offers enable row level security;

-- true when the caller's company is on the other side of a rental with p_org (so names show on both sides)
create or replace function public.rental_partner(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rental_offers o join public.rental_requests r on r.id = o.request_id
    where (o.vendor_org = p_org and public.sees_gear(r.renter_org)) or (r.renter_org = p_org and public.sees_gear(o.vendor_org)));
$$;

-- visibility helpers (security definer, so the policies below don't call each other and recurse)
create or replace function public.rental_req_renter(p_req uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rental_requests r where r.id = p_req and public.sees_gear(r.renter_org));
$$;
create or replace function public.rental_req_visible(p_req uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.rental_req_renter(p_req)
    or exists (select 1 from public.rental_offers o where o.request_id = p_req and public.sees_gear(o.vendor_org));
$$;

create policy rental_requests_select on public.rental_requests for select to authenticated using (public.rental_req_visible(id));
create policy rental_request_lines_select on public.rental_request_lines for select to authenticated using (public.rental_req_visible(request_id));
create policy rental_offers_select on public.rental_offers for select to authenticated
  using (public.sees_gear(vendor_org) or public.rental_req_renter(request_id));

revoke all on public.rental_requests, public.rental_request_lines, public.rental_offers from anon, public;
revoke insert, update, delete, truncate on public.rental_requests, public.rental_request_lines, public.rental_offers from authenticated;
grant select on public.rental_requests, public.rental_request_lines, public.rental_offers to authenticated;

-- rental companies can see each other's names (and renters see vendors') without being in Find AV Services
alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id)
  or (kind = 'labor' and public.is_production_user())
  or (kind = 'production' and listed)
  or public.planner_asked_me(id)
  or (kind = 'production' and rents_gear and public.is_production_user())
  or public.rental_partner(id));

-- ---------- who can rent to whom ----------
create or replace function public.rental_vendors(p_org uuid)
returns table(org_id uuid, name text, rental_note text, coverage text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.sees_gear(p_org) then raise exception 'Not found'; end if;
  return query select o.id, o.name, o.rental_note, o.coverage from public.orgs o
    where o.kind = 'production' and o.rents_gear and o.id <> p_org order by o.name;
end $$;

-- ---------- renter actions ----------
-- p_lines: [{"item_id": "..." (optional), "label": "...", "qty": 2}, ...]
create or replace function public.create_rental_request(p_event uuid, p_lines jsonb, p_vendors uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; e public.events; w record; rid uuid; ln jsonb; v_item uuid; v_label text; v_qty int; i int := 0; o uuid; n int := 0;
begin
  v_org := public.gear_event_org(p_event);  -- warehouse manager or company admin of the show's production company
  select * into e from public.events where id = p_event;
  if coalesce(e.end_date, e.start_date) < public.pilot_today() then raise exception 'This show is over'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item to rent'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'A request can have up to 50 items'; end if;
  if coalesce(array_length(p_vendors, 1), 0) = 0 then raise exception 'Pick at least one rental company'; end if;
  select * into w from public.gear_window(p_event);
  insert into public.rental_requests (event_id, renter_org, title, venue, city, start_date, end_date, note, created_by)
  values (p_event, v_org, left(e.name, 200), e.venue, e.city, w.w_start, w.w_end, nullif(left(trim(p_note), 1000), ''), auth.uid())
  returning id into rid;
  for ln in select value from jsonb_array_elements(p_lines) loop
    v_item := case when coalesce(ln->>'item_id', '') ~ '^[0-9a-fA-F-]{36}$' then (ln->>'item_id')::uuid end;
    v_qty := case when coalesce(ln->>'qty', '') ~ '^[0-9]{1,5}$' then (ln->>'qty')::int else 0 end;
    if v_item is not null and not exists (select 1 from public.inventory_items where id = v_item and org_id = v_org) then
      raise exception 'Choose one of your own inventory items'; end if;
    v_label := left(coalesce(nullif(trim(ln->>'label'), ''), (select name from public.inventory_items where id = v_item)), 200);
    continue when v_label is null or v_qty <= 0;
    if v_qty > 10000 then raise exception 'Quantities go up to 10,000'; end if;
    i := i + 1;
    insert into public.rental_request_lines (request_id, item_id, label, qty, position) values (rid, v_item, v_label, v_qty, i);
  end loop;
  if i = 0 then raise exception 'Add at least one item with a quantity'; end if;
  foreach o in array p_vendors loop
    if o <> v_org and exists (select 1 from public.orgs where id = o and kind = 'production' and rents_gear) then
      insert into public.rental_offers (request_id, vendor_org) values (rid, o) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'None of those companies take rental requests'; end if;
  return rid;
end $$;

create or replace function public.rental_renter_org(p_req uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select renter_org into v_org from public.rental_requests where id = p_req;
  if v_org is null or not public.is_warehouse(v_org) then raise exception 'Only the warehouse manager or a company admin can change this rental'; end if;
  return v_org;
end $$;

create or replace function public.withdraw_rental_offer(p_offer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers; r public.rental_requests;
begin
  select * into o from public.rental_offers where id = p_offer for update;
  if o.id is null then raise exception 'Not found'; end if;
  perform public.rental_renter_org(o.request_id);
  select * into r from public.rental_requests where id = o.request_id;
  if r.status <> 'open' or o.status not in ('requested','quoted') then raise exception 'This request is closed'; end if;
  update public.rental_offers set status = 'withdrawn' where id = p_offer;
end $$;

create or replace function public.accept_rental_offer(p_offer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers; r public.rental_requests;
begin
  select * into o from public.rental_offers where id = p_offer for update;
  if o.id is null then raise exception 'Not found'; end if;
  perform public.rental_renter_org(o.request_id);
  select * into r from public.rental_requests where id = o.request_id for update;
  if r.status <> 'open' then raise exception 'You already booked a company for this rental'; end if;
  if o.status <> 'quoted' then raise exception 'This company hasn''t sent a quote yet'; end if;
  update public.rental_offers set status = 'accepted', accepted_at = now() where id = p_offer;
  update public.rental_offers set status = 'not_selected' where request_id = r.id and id <> p_offer and status in ('requested','quoted');
  update public.rental_requests set status = 'booked' where id = r.id;
end $$;

-- close an open request, or cancel a booking before the gear is delivered
create or replace function public.cancel_rental_request(p_req uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rental_requests;
begin
  perform public.rental_renter_org(p_req);
  select * into r from public.rental_requests where id = p_req for update;
  if r.status = 'open' then
    update public.rental_offers set status = 'withdrawn' where request_id = p_req and status in ('requested','quoted');
  elsif r.status = 'booked' then
    if exists (select 1 from public.rental_offers where request_id = p_req and status in ('delivered','returned')) then
      raise exception 'The gear is already delivered. Ask the rental company to mark it returned.'; end if;
    update public.rental_offers set status = 'cancelled' where request_id = p_req and status = 'accepted';
  else
    raise exception 'This request is already closed';
  end if;
  update public.rental_requests set status = 'closed' where id = p_req;
end $$;

-- ---------- rental company actions ----------
create or replace function public.rental_vendor_offer(p_offer uuid) returns public.rental_offers
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers;
begin
  select * into o from public.rental_offers where id = p_offer for update;
  if o.id is null or not public.is_warehouse(o.vendor_org) then
    raise exception 'Only the rental company''s warehouse manager or a company admin can answer this'; end if;
  return o;
end $$;

create or replace function public.respond_rental_offer(p_offer uuid, p_total numeric, p_note text, p_decline boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers; r public.rental_requests;
begin
  o := public.rental_vendor_offer(p_offer);
  select * into r from public.rental_requests where id = o.request_id;
  if r.status <> 'open' or o.status not in ('requested','quoted') then raise exception 'This request is closed'; end if;
  if coalesce(p_decline, false) then
    update public.rental_offers set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), responded_at = now() where id = p_offer;
  else
    if coalesce(p_total, 0) <= 0 then raise exception 'Enter your quote total'; end if;
    if p_total > 10000000 then raise exception 'That total is too large'; end if;
    update public.rental_offers set status = 'quoted', quote_total = round(p_total, 2), quote_note = nullif(left(trim(p_note), 1000), ''),
      decline_reason = null, responded_at = now() where id = p_offer;
  end if;
end $$;

create or replace function public.mark_rental_delivered(p_offer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers;
begin
  o := public.rental_vendor_offer(p_offer);
  if o.status <> 'accepted' then raise exception 'Only a booked rental can be marked delivered'; end if;
  update public.rental_offers set status = 'delivered', delivered_at = now() where id = p_offer;
end $$;

create or replace function public.mark_rental_returned(p_offer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.rental_offers;
begin
  o := public.rental_vendor_offer(p_offer);
  if o.status <> 'delivered' then raise exception 'Mark the rental delivered first'; end if;
  update public.rental_offers set status = 'returned', returned_at = now() where id = p_offer;
  update public.rental_requests set status = 'done' where id = o.request_id;
end $$;

-- ---------- notifications ----------
create or replace function public.trg_rental_offers_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.rental_requests; renter text; vendor text;
begin
  select * into r from public.rental_requests where id = new.request_id;
  select name into renter from public.orgs where id = r.renter_org;
  select name into vendor from public.orgs where id = new.vendor_org;
  if tg_op = 'INSERT' then
    perform public.notify_warehouse(new.vendor_org, null, 'rental_new', 'Rental request from ' || renter || ': ' || r.title, '/rentals?tab=received');
  elsif new.status is distinct from old.status or new.quote_total is distinct from old.quote_total then
    if new.status = 'quoted' then
      perform public.notify_warehouse(r.renter_org, r.event_id, 'rental_quoted', vendor || ' sent a rental quote for ' || r.title, '/rentals');
    elsif new.status = 'declined' then
      perform public.notify_warehouse(r.renter_org, r.event_id, 'rental_declined', vendor || ' can''t rent for ' || r.title, '/rentals');
    elsif new.status = 'accepted' then
      perform public.notify_warehouse(new.vendor_org, null, 'rental_accepted', renter || ' booked your rental for ' || r.title, '/rentals?tab=received');
    elsif new.status in ('not_selected','withdrawn') then
      perform public.notify_warehouse(new.vendor_org, null, 'rental_closed', renter || ' went another way on ' || r.title, '/rentals?tab=received');
    elsif new.status = 'cancelled' then
      perform public.notify_warehouse(new.vendor_org, null, 'rental_cancelled', renter || ' cancelled the rental for ' || r.title, '/rentals?tab=received');
    elsif new.status = 'delivered' then
      perform public.notify_warehouse(r.renter_org, r.event_id, 'rental_delivered', vendor || ' delivered the rental for ' || r.title, '/rentals');
    elsif new.status = 'returned' then
      perform public.notify_warehouse(r.renter_org, r.event_id, 'rental_returned', vendor || ' marked the rental for ' || r.title || ' returned', '/rentals');
    end if;
  end if;
  return new;
end $$;
create trigger rental_offers_notify after insert or update on public.rental_offers for each row execute function public.trg_rental_offers_notify();

-- ---------- availability: booked rentals count toward the show ----------
create or replace function public.gear_availability(p_event uuid)
returns table(item_id uuid, item_name text, needed int, owned int, elsewhere int, available int, short int)
language plpgsql stable security definer set search_path = '' as $function$
#variable_conflict use_column
declare e public.events; w record;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or not public.sees_gear(e.production_org) then raise exception 'Not found'; end if;
  select * into w from public.gear_window(p_event);
  return query
    with need as (select l.item_id, sum(l.qty)::int n from public.gear_lines l where l.event_id = p_event group by 1),
    other as (
      select l.item_id, sum(l.qty)::int n from public.gear_lines l join public.events x on x.id = l.event_id
      cross join lateral public.gear_window(x.id) ow
      where x.production_org = e.production_org and x.id <> p_event and l.status <> 'returned'
        and ow.w_start <= w.w_end and ow.w_end >= w.w_start and l.item_id in (select item_id from need)
      group by 1),
    rented as (
      select rl.item_id, sum(rl.qty)::int n from public.rental_request_lines rl join public.rental_requests rr on rr.id = rl.request_id
      where rr.event_id = p_event and rr.renter_org = e.production_org and rl.item_id is not null
        and exists (select 1 from public.rental_offers ro where ro.request_id = rr.id and ro.status in ('accepted','delivered','returned'))
      group by 1)
    select it.id, it.name, need.n, it.quantity, coalesce(other.n, 0),
      greatest(it.quantity - coalesce(other.n, 0), 0) + coalesce(rented.n, 0),
      greatest(need.n - greatest(it.quantity - coalesce(other.n, 0), 0) - coalesce(rented.n, 0), 0)
    from need join public.inventory_items it on it.id = need.item_id
      left join other on other.item_id = need.item_id left join rented on rented.item_id = need.item_id
    order by it.name;
end $function$;

-- ---------- action items ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('rental_answer' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''rental_answer'', ''Answer rental request: '' || r.title, r.title, ''/rentals?tab=received'', r.start_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = ''requested'' and r.status = ''open'' and public.is_warehouse(o.vendor_org)
  union all
  select ''rental_compare'', ''Compare rental quotes: '' || r.title, r.title, ''/rentals'', r.start_date
    from public.rental_requests r, me
    where r.status = ''open'' and public.is_warehouse(r.renter_org)
      and exists (select 1 from public.rental_offers o where o.request_id = r.id and o.status = ''quoted'')
  union all
  select ''rental_deliver'', ''Deliver rental: '' || r.title, r.title, ''/rentals?tab=received'', r.start_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = ''accepted'' and public.is_warehouse(o.vendor_org) and r.start_date <= me.today + 2
\1order by 5 nulls last');
    if position('rental_answer' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

-- ---------- grants ----------
revoke execute on function public.set_org_rentals(uuid, boolean, text), public.rental_partner(uuid), public.rental_req_renter(uuid), public.rental_req_visible(uuid), public.rental_vendors(uuid),
  public.create_rental_request(uuid, jsonb, uuid[], text), public.rental_renter_org(uuid), public.withdraw_rental_offer(uuid),
  public.accept_rental_offer(uuid), public.cancel_rental_request(uuid), public.rental_vendor_offer(uuid),
  public.respond_rental_offer(uuid, numeric, text, boolean, text), public.mark_rental_delivered(uuid), public.mark_rental_returned(uuid),
  public.trg_rental_offers_notify() from public, anon;
revoke execute on function public.rental_renter_org(uuid), public.rental_vendor_offer(uuid), public.trg_rental_offers_notify() from authenticated;
grant execute on function public.set_org_rentals(uuid, boolean, text), public.rental_partner(uuid), public.rental_req_renter(uuid), public.rental_req_visible(uuid), public.rental_vendors(uuid),
  public.create_rental_request(uuid, jsonb, uuid[], text), public.withdraw_rental_offer(uuid), public.accept_rental_offer(uuid),
  public.cancel_rental_request(uuid), public.respond_rental_offer(uuid, numeric, text, boolean, text),
  public.mark_rental_delivered(uuid), public.mark_rental_returned(uuid) to authenticated;
