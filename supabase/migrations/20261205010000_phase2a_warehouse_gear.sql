-- Phase 2a: warehouse inventory, kits and show gear lists.
-- Approach: start from the quote, finish in the warehouse, with saved kits.
-- * When a planner approves a quote, the show gets a draft gear list with one section per quote line.
--   Lines from an approved change request add sections too (flagged so the warehouse reviews them).
-- * The warehouse manager (Warehouse department) and company admins fill sections with inventory items or kits.
--   A kit confirmed for a quote line is remembered and fills in automatically next time.
-- * Availability counts gear on other shows whose dates overlap, including prep and return days (default 1 and 1).
-- Access: warehouse + admins manage; other production office staff and labor coordinators view;
-- in-house technicians, outside labor companies and planners have no access.
-- Assumptions: quantities (not serial numbers); one warehouse per production company.

-- ---------- who ----------
create or replace function public.is_warehouse(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id
    where m.org_id = p_org and o.kind = 'production' and m.user_id = (select auth.uid())
      and (m.role = 'admin' or m.department = 'warehouse'));
$$;
-- production office staff (not in-house technicians) can view gear
create or replace function public.sees_gear(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orgs o where o.id = p_org and o.kind = 'production')
    and public.is_member(p_org) and not public.is_inhouse_tech(p_org);
$$;
create or replace function public.notify_warehouse(p_org uuid, p_event uuid, p_kind text, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, p_kind, left(p_title, 240), p_link from public.memberships m
  where p_org is not null and m.org_id = p_org and (m.role = 'admin' or m.department = 'warehouse') and m.user_id is distinct from auth.uid();
$$;
create or replace function public.gear_norm(p text) returns text
language sql immutable set search_path = '' as $$ select regexp_replace(lower(trim(coalesce(p, ''))), '\s+', ' ', 'g') $$;

-- ---------- tables ----------
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  department_id uuid references public.av_departments(id) on delete set null,
  quantity int not null default 0 check (quantity >= 0 and quantity <= 100000),
  notes text check (notes is null or length(notes) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index inventory_items_org_name on public.inventory_items (org_id, public.gear_norm(name));
create index inventory_items_department on public.inventory_items (department_id);

create table public.kits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index kits_org_name on public.kits (org_id, public.gear_norm(name));

create table public.kit_items (
  kit_id uuid not null references public.kits(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  qty int not null check (qty > 0 and qty <= 10000),
  primary key (kit_id, item_id)
);
create index kit_items_item on public.kit_items (item_id);

-- a quote-line label the warehouse matched to a kit; fills in automatically next time
create table public.kit_matches (
  org_id uuid not null references public.orgs(id) on delete cascade,
  label_norm text not null,
  kit_id uuid not null references public.kits(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (org_id, label_norm)
);
create index kit_matches_kit on public.kit_matches (kit_id);

-- per-show gear settings (kept off events so planners can't change them)
create table public.event_gear (
  event_id uuid primary key references public.events(id) on delete cascade,
  prep_days int not null default 1 check (prep_days between 0 and 30),
  return_days int not null default 1 check (return_days between 0 and 30),
  created_at timestamptz not null default now()
);

create table public.gear_sections (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  source text not null check (source in ('quote','change','manual')),
  quote_id uuid references public.quotes(id) on delete set null,
  change_id uuid references public.change_requests(id) on delete set null,
  line_no int,
  label text not null check (length(trim(label)) between 1 and 200),
  quote_qty numeric,
  position int not null default 0,
  kit_id uuid references public.kits(id) on delete set null,          -- kit applied to this section
  suggested_kit uuid references public.kits(id) on delete set null,   -- same-name kit, waiting for the warehouse to confirm
  flag text check (flag in ('change','kit_filled')),                   -- needs a look; cleared by the warehouse
  created_at timestamptz not null default now()
);
create index gear_sections_event on public.gear_sections (event_id, position);
create index gear_sections_quote on public.gear_sections (quote_id);
create index gear_sections_change on public.gear_sections (change_id);
create index gear_sections_kit on public.gear_sections (kit_id);
create index gear_sections_suggested on public.gear_sections (suggested_kit);
create unique index gear_sections_source_line on public.gear_sections (event_id, source, coalesce(quote_id, change_id), line_no) where line_no is not null;

create table public.gear_lines (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.gear_sections(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  qty int not null check (qty > 0 and qty <= 10000),
  status text not null default 'planned' check (status in ('planned','pulled','packed','loaded','returned','damaged')),
  note text check (note is null or length(note) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (section_id, item_id)
);
create index gear_lines_event on public.gear_lines (event_id);
create index gear_lines_item on public.gear_lines (item_id);
create index gear_lines_updated_by on public.gear_lines (updated_by);

-- ---------- access (reads through RLS; all writes through the functions below) ----------
alter table public.inventory_items enable row level security;
alter table public.kits enable row level security;
alter table public.kit_items enable row level security;
alter table public.kit_matches enable row level security;
alter table public.event_gear enable row level security;
alter table public.gear_sections enable row level security;
alter table public.gear_lines enable row level security;

create policy inventory_select on public.inventory_items for select to authenticated using (public.sees_gear(org_id));
create policy kits_select on public.kits for select to authenticated using (public.sees_gear(org_id));
create policy kit_items_select on public.kit_items for select to authenticated
  using (exists (select 1 from public.kits k where k.id = kit_items.kit_id and public.sees_gear(k.org_id)));
create policy kit_matches_select on public.kit_matches for select to authenticated using (public.sees_gear(org_id));
create policy event_gear_select on public.event_gear for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_gear.event_id and public.sees_gear(e.production_org)));
create policy gear_sections_select on public.gear_sections for select to authenticated
  using (exists (select 1 from public.events e where e.id = gear_sections.event_id and public.sees_gear(e.production_org)));
create policy gear_lines_select on public.gear_lines for select to authenticated
  using (exists (select 1 from public.events e where e.id = gear_lines.event_id and public.sees_gear(e.production_org)));

revoke all on public.inventory_items, public.kits, public.kit_items, public.kit_matches, public.event_gear, public.gear_sections, public.gear_lines from anon, public;
revoke insert, update, delete, truncate on public.inventory_items, public.kits, public.kit_items, public.kit_matches, public.event_gear, public.gear_sections, public.gear_lines from authenticated;
grant select on public.inventory_items, public.kits, public.kit_items, public.kit_matches, public.event_gear, public.gear_sections, public.gear_lines to authenticated;

-- ---------- drafting gear lists from quotes and approved changes ----------
-- Adds one section per line (skips lines already drafted). A remembered kit fills in; a same-name kit is suggested.
create or replace function public.draft_gear_sections(p_event uuid, p_source text, p_ref uuid, p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $function$
declare e public.events; ln jsonb; i int := 0; n int := 0; pos int; sid uuid; v_label text; v_kit uuid; v_sugg uuid;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' then return 0; end if;
  insert into public.event_gear (event_id) values (p_event) on conflict do nothing;
  select coalesce(max(position), 0) into pos from public.gear_sections where event_id = p_event;
  for ln in select value from jsonb_array_elements(p_lines) loop
    i := i + 1;
    v_label := left(nullif(trim(ln->>'label'), ''), 200);
    continue when v_label is null;
    continue when exists (select 1 from public.gear_sections s where s.event_id = p_event and s.source = p_source
      and coalesce(s.quote_id, s.change_id) = p_ref and s.line_no = i);
    select m.kit_id into v_kit from public.kit_matches m where m.org_id = e.production_org and m.label_norm = public.gear_norm(v_label);
    v_sugg := null;
    if v_kit is null then
      select k.id into v_sugg from public.kits k where k.org_id = e.production_org and public.gear_norm(k.name) = public.gear_norm(v_label);
    end if;
    pos := pos + 1;
    insert into public.gear_sections (event_id, source, quote_id, change_id, line_no, label, quote_qty, position, kit_id, suggested_kit, flag)
    values (p_event, p_source, case when p_source = 'quote' then p_ref end, case when p_source = 'change' then p_ref end, i, v_label,
      case when (ln->>'qty') ~ '^-?[0-9]+(\.[0-9]+)?$' then (ln->>'qty')::numeric end, pos, v_kit, v_sugg,
      case when p_source = 'change' then 'change' when v_kit is not null then 'kit_filled' end)
    returning id into sid;
    if v_kit is not null then
      insert into public.gear_lines (section_id, event_id, item_id, qty)
      select sid, p_event, ki.item_id, ki.qty from public.kit_items ki join public.inventory_items it on it.id = ki.item_id
      where ki.kit_id = v_kit and it.active;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;
revoke execute on function public.draft_gear_sections(uuid, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.trg_quote_gear() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare n int; e public.events;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    n := public.draft_gear_sections(new.event_id, 'quote', new.id, new.lines);
    if n > 0 then
      select * into e from public.events where id = new.event_id;
      perform public.notify_warehouse(e.production_org, e.id, 'gear', 'Gear list drafted: ' || e.name || ' (' || n || ' section' || case when n = 1 then '' else 's' end || ')', '/events/' || e.id);
    end if;
  end if;
  return new;
end $function$;
create trigger quote_gear after update of status on public.quotes for each row execute function public.trg_quote_gear();

create or replace function public.trg_change_gear() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare n int; e public.events; v_lines jsonb;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    select r.lines into v_lines from public.change_revisions r where r.change_id = new.id order by r.rev_no desc limit 1;
    n := public.draft_gear_sections(new.event_id, 'change', new.id, v_lines);
    if n > 0 then
      select * into e from public.events where id = new.event_id;
      perform public.notify_warehouse(e.production_org, e.id, 'gear', 'Approved change adds gear: ' || e.name || ' · ' || new.title, '/events/' || e.id);
    end if;
  end if;
  return new;
end $function$;
create trigger change_gear after update of status on public.change_requests for each row execute function public.trg_change_gear();

-- ---------- warehouse actions ----------
create or replace function public.save_inventory_item(p_org uuid, p_item uuid, p_name text, p_department uuid, p_quantity int, p_notes text, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_id uuid;
begin
  if not public.is_warehouse(p_org) then raise exception 'Only the warehouse manager or a company admin can change inventory'; end if;
  if nullif(trim(p_name), '') is null then raise exception 'Enter an item name'; end if;
  if p_quantity is null or p_quantity < 0 then raise exception 'Quantity must be 0 or more'; end if;
  if exists (select 1 from public.inventory_items x where x.org_id = p_org and public.gear_norm(x.name) = public.gear_norm(p_name) and x.id is distinct from p_item) then
    raise exception 'You already have an item called %', trim(p_name); end if;
  if p_item is null then
    insert into public.inventory_items (org_id, name, department_id, quantity, notes, active)
    values (p_org, trim(p_name), p_department, p_quantity, nullif(trim(p_notes), ''), coalesce(p_active, true)) returning id into v_id;
  else
    update public.inventory_items set name = trim(p_name), department_id = p_department, quantity = p_quantity,
      notes = nullif(trim(p_notes), ''), active = coalesce(p_active, active), updated_at = now()
    where id = p_item and org_id = p_org returning id into v_id;
    if v_id is null then raise exception 'Item not found'; end if;
  end if;
  return v_id;
end $function$;

-- p_items: [{"item_id": "...", "qty": 2}, ...]
create or replace function public.save_kit(p_org uuid, p_kit uuid, p_name text, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_id uuid;
begin
  if not public.is_warehouse(p_org) then raise exception 'Only the warehouse manager or a company admin can change kits'; end if;
  if nullif(trim(p_name), '') is null then raise exception 'Enter a kit name'; end if;
  if exists (select 1 from public.kits x where x.org_id = p_org and public.gear_norm(x.name) = public.gear_norm(p_name) and x.id is distinct from p_kit) then
    raise exception 'You already have a kit called %', trim(p_name); end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]')) j
             where not exists (select 1 from public.inventory_items it where it.id = (j->>'item_id')::uuid and it.org_id = p_org)) then
    raise exception 'A kit can only use your own inventory items'; end if;
  if p_kit is null then
    insert into public.kits (org_id, name, notes) values (p_org, trim(p_name), nullif(trim(p_notes), '')) returning id into v_id;
  else
    update public.kits set name = trim(p_name), notes = nullif(trim(p_notes), ''), updated_at = now() where id = p_kit and org_id = p_org returning id into v_id;
    if v_id is null then raise exception 'Kit not found'; end if;
    delete from public.kit_items where kit_id = v_id;
  end if;
  insert into public.kit_items (kit_id, item_id, qty)
  select v_id, (j->>'item_id')::uuid, sum((j->>'qty')::int) from jsonb_array_elements(coalesce(p_items, '[]')) j
  where coalesce((j->>'qty')::int, 0) > 0 group by 2;
  return v_id;
end $function$;

create or replace function public.delete_kit(p_kit uuid) returns void
language plpgsql security definer set search_path = '' as $function$
declare k public.kits;
begin
  select * into k from public.kits where id = p_kit;
  if k.id is null or not public.is_warehouse(k.org_id) then raise exception 'Kit not found'; end if;
  delete from public.kits where id = p_kit;  -- shows keep their gear lines; only the link to the kit is cleared
end $function$;

-- the event's production company, if the caller can manage its gear
create or replace function public.gear_event_org(p_event uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $function$
declare v_org uuid;
begin
  select production_org into v_org from public.events where id = p_event;
  if v_org is null or not public.is_warehouse(v_org) then raise exception 'Only the warehouse manager or a company admin can change this gear list'; end if;
  return v_org;
end $function$;

create or replace function public.set_gear_window(p_event uuid, p_prep int, p_return int) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  perform public.gear_event_org(p_event);
  if p_prep not between 0 and 30 or p_return not between 0 and 30 then raise exception 'Prep and return days must be 0 to 30'; end if;
  insert into public.event_gear (event_id, prep_days, return_days) values (p_event, p_prep, p_return)
  on conflict (event_id) do update set prep_days = excluded.prep_days, return_days = excluded.return_days;
end $function$;

create or replace function public.add_gear_section(p_event uuid, p_label text) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare v_id uuid;
begin
  perform public.gear_event_org(p_event);
  if nullif(trim(p_label), '') is null then raise exception 'Enter a section name'; end if;
  insert into public.event_gear (event_id) values (p_event) on conflict do nothing;
  insert into public.gear_sections (event_id, source, label, position)
  values (p_event, 'manual', left(trim(p_label), 200), coalesce((select max(position) from public.gear_sections where event_id = p_event), 0) + 1)
  returning id into v_id;
  return v_id;
end $function$;

create or replace function public.delete_gear_section(p_section uuid) returns void
language plpgsql security definer set search_path = '' as $function$
declare s public.gear_sections;
begin
  select * into s from public.gear_sections where id = p_section;
  if s.id is null then raise exception 'Section not found'; end if;
  perform public.gear_event_org(s.event_id);
  if exists (select 1 from public.gear_lines where section_id = p_section and status <> 'planned') then
    raise exception 'Some gear in this section is already pulled. Set it back to planned first.'; end if;
  delete from public.gear_sections where id = p_section;
end $function$;

-- add, change or remove (qty 0) one item in a section
create or replace function public.set_gear_line(p_section uuid, p_item uuid, p_qty int) returns void
language plpgsql security definer set search_path = '' as $function$
declare s public.gear_sections; v_org uuid;
begin
  select * into s from public.gear_sections where id = p_section;
  if s.id is null then raise exception 'Section not found'; end if;
  v_org := public.gear_event_org(s.event_id);
  if not exists (select 1 from public.inventory_items where id = p_item and org_id = v_org) then raise exception 'Choose one of your inventory items'; end if;
  if coalesce(p_qty, 0) <= 0 then
    if exists (select 1 from public.gear_lines where section_id = p_section and item_id = p_item and status <> 'planned') then
      raise exception 'This item is already pulled. Set it back to planned first.'; end if;
    delete from public.gear_lines where section_id = p_section and item_id = p_item;
  else
    insert into public.gear_lines (section_id, event_id, item_id, qty, updated_by) values (p_section, s.event_id, p_item, p_qty, auth.uid())
    on conflict (section_id, item_id) do update set qty = excluded.qty, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $function$;

-- add a kit's items to a section (adds to quantities already there); optionally remember the match for this label
create or replace function public.apply_kit(p_section uuid, p_kit uuid, p_remember boolean) returns void
language plpgsql security definer set search_path = '' as $function$
declare s public.gear_sections; v_org uuid;
begin
  select * into s from public.gear_sections where id = p_section;
  if s.id is null then raise exception 'Section not found'; end if;
  v_org := public.gear_event_org(s.event_id);
  if not exists (select 1 from public.kits where id = p_kit and org_id = v_org) then raise exception 'Kit not found'; end if;
  insert into public.gear_lines (section_id, event_id, item_id, qty, updated_by)
  select p_section, s.event_id, ki.item_id, ki.qty, auth.uid() from public.kit_items ki join public.inventory_items it on it.id = ki.item_id
  where ki.kit_id = p_kit and it.active
  on conflict (section_id, item_id) do update set qty = public.gear_lines.qty + excluded.qty, updated_by = excluded.updated_by, updated_at = now();
  update public.gear_sections set kit_id = p_kit, suggested_kit = null where id = p_section;
  if coalesce(p_remember, false) and s.source <> 'manual' then
    insert into public.kit_matches (org_id, label_norm, kit_id) values (v_org, public.gear_norm(s.label), p_kit)
    on conflict (org_id, label_norm) do update set kit_id = excluded.kit_id;
  end if;
end $function$;

-- save a section's items as a new kit, remembered for this quote line's wording
create or replace function public.save_section_as_kit(p_section uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare s public.gear_sections; v_org uuid; v_kit uuid;
begin
  select * into s from public.gear_sections where id = p_section;
  if s.id is null then raise exception 'Section not found'; end if;
  v_org := public.gear_event_org(s.event_id);
  if not exists (select 1 from public.gear_lines where section_id = p_section) then raise exception 'Add items to this section first'; end if;
  v_kit := public.save_kit(v_org, null, coalesce(nullif(trim(p_name), ''), s.label), null,
    (select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty)) from public.gear_lines where section_id = p_section));
  update public.gear_sections set kit_id = v_kit, suggested_kit = null where id = p_section;
  if s.source <> 'manual' then
    insert into public.kit_matches (org_id, label_norm, kit_id) values (v_org, public.gear_norm(s.label), v_kit)
    on conflict (org_id, label_norm) do update set kit_id = excluded.kit_id;
  end if;
  return v_kit;
end $function$;

create or replace function public.clear_gear_flag(p_section uuid) returns void
language plpgsql security definer set search_path = '' as $function$
declare s public.gear_sections;
begin
  select * into s from public.gear_sections where id = p_section;
  if s.id is null then raise exception 'Section not found'; end if;
  perform public.gear_event_org(s.event_id);
  update public.gear_sections set flag = null where id = p_section;
end $function$;

-- prep tracking (screens come in 2e)
create or replace function public.set_gear_status(p_line uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $function$
declare l public.gear_lines;
begin
  select * into l from public.gear_lines where id = p_line;
  if l.id is null then raise exception 'Gear line not found'; end if;
  perform public.gear_event_org(l.event_id);
  if p_status not in ('planned','pulled','packed','loaded','returned','damaged') then raise exception 'Unknown status'; end if;
  if p_status = 'damaged' and nullif(trim(p_note), '') is null then raise exception 'Say what was damaged'; end if;
  update public.gear_lines set status = p_status, note = coalesce(nullif(left(trim(p_note), 500), ''), note), updated_by = auth.uid(), updated_at = now() where id = p_line;
end $function$;

-- ---------- availability ----------
-- the dates a show holds gear: start minus prep days through end plus return days
create or replace function public.gear_window(p_event uuid, out w_start date, out w_end date)
language sql stable security definer set search_path = '' as $$
  select e.start_date - coalesce(g.prep_days, 1), coalesce(e.end_date, e.start_date) + coalesce(g.return_days, 1)
  from public.events e left join public.event_gear g on g.event_id = e.id where e.id = p_event;
$$;

-- per item on this show: needed, owned, held by other shows on overlapping dates, and how many short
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
      group by 1)
    select it.id, it.name, need.n, it.quantity, coalesce(other.n, 0), greatest(it.quantity - coalesce(other.n, 0), 0),
      greatest(need.n - greatest(it.quantity - coalesce(other.n, 0), 0), 0)
    from need join public.inventory_items it on it.id = need.item_id left join other on other.item_id = need.item_id
    order by it.name;
end $function$;

-- upcoming shows with anything short (for the Warehouse page, and rental requests in Phase 3)
create or replace function public.warehouse_shortages(p_org uuid)
returns table(event_id uuid, event_name text, start_date date, item_id uuid, item_name text, needed int, available int, short int)
language plpgsql stable security definer set search_path = '' as $function$
#variable_conflict use_column
begin
  if not public.sees_gear(p_org) then raise exception 'Not found'; end if;
  return query
    select x.id, x.name, x.start_date, a.item_id, a.item_name, a.needed, a.available, a.short
    from public.events x cross join lateral public.gear_availability(x.id) a
    where x.production_org = p_org and coalesce(x.end_date, x.start_date) >= current_date
      and exists (select 1 from public.gear_lines l where l.event_id = x.id) and a.short > 0
    order by x.start_date, x.name, a.item_name;
end $function$;

revoke execute on function public.is_warehouse(uuid), public.sees_gear(uuid), public.notify_warehouse(uuid, uuid, text, text, text),
  public.trg_quote_gear(), public.trg_change_gear(), public.gear_event_org(uuid), public.gear_window(uuid) from public, anon;
revoke execute on function public.notify_warehouse(uuid, uuid, text, text, text), public.trg_quote_gear(), public.trg_change_gear() from authenticated;
revoke execute on function public.save_inventory_item(uuid, uuid, text, uuid, int, text, boolean), public.save_kit(uuid, uuid, text, text, jsonb),
  public.delete_kit(uuid), public.set_gear_window(uuid, int, int), public.add_gear_section(uuid, text), public.delete_gear_section(uuid),
  public.set_gear_line(uuid, uuid, int), public.apply_kit(uuid, uuid, boolean), public.save_section_as_kit(uuid, text), public.clear_gear_flag(uuid),
  public.set_gear_status(uuid, text, text), public.gear_availability(uuid), public.warehouse_shortages(uuid) from public, anon;
grant execute on function public.is_warehouse(uuid), public.sees_gear(uuid), public.gear_event_org(uuid), public.gear_window(uuid),
  public.save_inventory_item(uuid, uuid, text, uuid, int, text, boolean), public.save_kit(uuid, uuid, text, text, jsonb),
  public.delete_kit(uuid), public.set_gear_window(uuid, int, int), public.add_gear_section(uuid, text), public.delete_gear_section(uuid),
  public.set_gear_line(uuid, uuid, int), public.apply_kit(uuid, uuid, boolean), public.save_section_as_kit(uuid, text), public.clear_gear_flag(uuid),
  public.set_gear_status(uuid, text, text), public.gear_availability(uuid), public.warehouse_shortages(uuid) to authenticated;
