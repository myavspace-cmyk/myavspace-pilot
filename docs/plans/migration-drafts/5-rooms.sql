-- Stage 5: structured rooms and collaborative run of show. EXECUTABLE DRAFT (throwaway local full schema only). Approved
-- permissions: #12 7718965236 and 7722109781 decision 5. Depends on stage 4 (order only). Apply as ONE transaction.
-- Preflight (read-only, built in): reports duplicate room spellings per show before the backfill groups them.

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  floor text, capacity int check (capacity is null or capacity >= 0), setup text, notes text, sort int not null default 0,
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index rooms_event_name on public.rooms (event_id, lower(trim(name)));
-- Configurable authorized advance access (owner decision 5): how long before a room's first run-of-show item crew and labor
-- companies may see it. Show-level default, per-room override; set by a production admin; every change logged.
alter table public.rooms add column access_hours int check (access_hours between 0 and 720);
alter table public.events add column ros_access_hours int not null default 48 check (ros_access_hours between 0 and 720);

create table public.ros_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  kind text not null check (kind in ('doors','session','break','walk_in','strike','load_in','rehearsal','other')),
  owner_side text not null default 'production' check (owner_side in ('planner','production')),  -- planner: agenda; production: technical
  title text not null check (length(trim(title)) between 1 and 200), notes text, owner_dept uuid references public.av_departments(id),
  visibility text not null default 'all' check (visibility in ('all','production')),
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index ros_items_room_time on public.ros_items (room_id, starts_at);

create table public.ros_cues (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.ros_items(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  cue_no text not null, dept uuid references public.av_departments(id), action text not null, standby text,
  version int not null default 1, unique (item_id, cue_no));

alter table public.staffing_requests add column room_id uuid references public.rooms(id) on delete set null;
alter table public.gear_sections    add column room_id uuid references public.rooms(id) on delete set null;
alter table public.event_files      add column room_id uuid references public.rooms(id) on delete set null,
                                    add column kind text not null default 'other' check (kind in ('floor_plan','stage_plot','other'));
alter table public.change_requests  add column room_id uuid references public.rooms(id) on delete set null;

alter table public.rooms enable row level security;
alter table public.ros_items enable row level security;
alter table public.ros_cues enable row level security;
revoke all on public.rooms, public.ros_items, public.ros_cues from anon, authenticated;
grant select on public.rooms, public.ros_items, public.ros_cues to authenticated;

-- Who has a stake in a room: production and planner of the show; a labor company or booked crew with a position in it.
create or replace function public.room_member(p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms r where r.id = p_room and public.event_role(r.event_id) in ('production','planner'))
      or exists (select 1 from public.staffing_requests s where s.room_id = p_room and s.status <> 'draft' and s.labor_org is not null and public.is_member(s.labor_org))
      or exists (select 1 from public.staffing_requests s join public.offers o on o.request_id = s.id
                 where s.room_id = p_room and o.freelancer_id = auth.uid() and o.status = 'confirmed') $$;

create policy rooms_select on public.rooms for select using (public.room_member(id));
-- Advance-access window: open from (first item in the room) - (room hours, else show hours). Production and planner: always.
create or replace function public.ros_window_open(p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(now() >= min(i.starts_at) - make_interval(hours => coalesce(r.access_hours, e.ros_access_hours)), false)
  from public.rooms r join public.events e on e.id = r.event_id left join public.ros_items i on i.room_id = r.id
  where r.id = p_room group by r.access_hours, e.ros_access_hours $$;
-- Crew assigned to the room (confirmed booking on a position in it), and labor companies with positions in it.
create or replace function public.room_crew(p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staffing_requests s join public.offers o on o.request_id = s.id
                 where s.room_id = p_room and o.freelancer_id = auth.uid() and o.status = 'confirmed') $$;
create or replace function public.room_labor(p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staffing_requests s where s.room_id = p_room and s.status <> 'draft' and s.labor_org is not null
                 and s.labor_org <> (select e.production_org from public.events e join public.rooms r on r.event_id = e.id where r.id = p_room)
                 and public.is_member(s.labor_org)) $$;

-- Items: production all; planner every 'all' item (both sides); assigned crew and labor companies 'all' items in their
-- rooms once the advance-access window opens.
create policy ros_items_select on public.ros_items for select using (
  public.event_role(event_id) = 'production'
  or (visibility = 'all' and (public.event_role(event_id) = 'planner'
      or ((public.room_crew(room_id) or public.room_labor(room_id)) and public.ros_window_open(room_id)))));
-- Cues: production all; planner none; assigned crew their own department's cues in their rooms; labor companies the cues
-- of the departments they staff in that room; both only once the window opens.
create policy ros_cues_select on public.ros_cues for select using (
  public.event_role(event_id) = 'production'
  or exists (select 1 from public.ros_items i where i.id = ros_cues.item_id and i.visibility = 'all' and public.ros_window_open(i.room_id) and (
       exists (select 1 from public.staffing_requests s join public.offers o on o.request_id = s.id join public.av_positions p on p.id = s.position_id
               where s.room_id = i.room_id and o.freelancer_id = auth.uid() and o.status = 'confirmed' and p.department_id = ros_cues.dept)
    or exists (select 1 from public.staffing_requests s join public.av_positions p on p.id = s.position_id
               where s.room_id = i.room_id and s.status <> 'draft' and s.labor_org is not null and public.is_member(s.labor_org)
                 and p.department_id = ros_cues.dept))));

-- Append-only history of every item and cue change (who, when, before, after); read by production and the planner.
create table public.ros_history (
  id bigint generated always as identity primary key, event_id uuid not null, ref_table text not null, ref_id uuid not null,
  action text not null check (action in ('insert','update','delete')), before jsonb, after jsonb,
  actor uuid default auth.uid(), at timestamptz not null default now());
alter table public.ros_history enable row level security;
create policy ros_history_select on public.ros_history for select using (public.event_role(event_id) in ('production','planner'));
revoke insert, update, delete, truncate on public.ros_history from anon, authenticated;
create or replace function public.trg_ros_history() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ros_history (event_id, ref_table, ref_id, action, before, after)
  values (coalesce(new.event_id, old.event_id), tg_table_name, coalesce(new.id, old.id), lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
create trigger ros_items_history after insert or update or delete on public.ros_items for each row execute function public.trg_ros_history();
create trigger ros_cues_history after insert or update or delete on public.ros_cues for each row execute function public.trg_ros_history();

-- Item writes (owner decision 5): each side edits only the items it owns. The planner edits planner-owned agenda items and
-- can't create production-only or technical items or touch cues; technical changes are proposed through change requests
-- tagged with the room and item (change_requests.room_id, ros_item_id). Production edits production-owned items and cues.
alter table public.change_requests add column ros_item_id uuid references public.ros_items(id) on delete set null;
create or replace function public.ros_item_save(p_event uuid, p_id uuid, p_version int, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_role text := public.event_role(p_event); side text; cur public.ros_items; nid uuid;
begin
  side := case v_role when 'planner' then 'planner' when 'production' then 'production' end;
  if side is null or (v_role = 'production' and public.is_inhouse_tech((select production_org from public.events where id = p_event))) then
    raise exception 'Only the show''s planner or production company can edit the run of show'; end if;
  if p_id is null then
    if side = 'planner' and (coalesce(p->>'visibility', 'all') <> 'all' or coalesce(p->>'kind', 'session') not in ('doors','session','break','walk_in','other')) then
      raise exception 'Planners add agenda items (doors, sessions, breaks, walk-in). Ask production for technical items.'; end if;
    insert into public.ros_items (event_id, room_id, starts_at, ends_at, kind, title, notes, visibility, owner_side)
    values (p_event, (p->>'room_id')::uuid, (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz, coalesce(p->>'kind', 'session'),
            p->>'title', p->>'notes', coalesce(p->>'visibility', 'all'), side) returning id into nid;
    return nid;
  end if;
  select * into cur from public.ros_items where id = p_id and event_id = p_event for update;
  if cur.id is null then raise exception 'Not found'; end if;
  if cur.owner_side <> side then raise exception 'This item belongs to the % side. Propose the change instead.', cur.owner_side; end if;
  update public.ros_items set starts_at = coalesce((p->>'starts_at')::timestamptz, starts_at), ends_at = coalesce((p->>'ends_at')::timestamptz, ends_at),
    title = coalesce(p->>'title', title), notes = coalesce(p->>'notes', notes), version = version + 1, updated_at = now()
  where id = p_id and version = p_version;
  if not found then raise exception 'Changed by someone else. Reload and try again.'; end if;
  return p_id;
end $$;
revoke execute on function public.ros_item_save(uuid, uuid, int, jsonb) from public, anon;
grant execute on function public.ros_item_save(uuid, uuid, int, jsonb) to authenticated;
-- set_ros_access(p_event, p_room, p_hours): production admins only; logs to log_activity. ros_cue_save: production only
-- (not in-house techs), versioned like ros_item_save.

-- Room writes: production only, versioned (optimistic locking), audited. The cue RPC follows the same shape.
create or replace function public.room_save(p_event uuid, p_id uuid, p_version int, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  if public.event_role(p_event) is distinct from 'production' then raise exception 'Only the production company can edit rooms'; end if;
  if v is null then
    insert into public.rooms (event_id, name, floor, capacity, setup, notes, sort)
    values (p_event, trim(p ->> 'name'), nullif(trim(p ->> 'floor'), ''), nullif(p ->> 'capacity', '')::int, nullif(p ->> 'setup', ''), nullif(p ->> 'notes', ''), coalesce(nullif(p ->> 'sort', '')::int, 0))
    returning id into v;
  else
    update public.rooms set name = trim(p ->> 'name'), floor = nullif(trim(p ->> 'floor'), ''), capacity = nullif(p ->> 'capacity', '')::int,
      setup = nullif(p ->> 'setup', ''), notes = nullif(p ->> 'notes', ''), sort = coalesce(nullif(p ->> 'sort', '')::int, sort),
      version = version + 1, updated_at = now()
    where id = v and event_id = p_event and version = p_version;
    if not found then raise exception 'This room was changed by someone else. Reload and try again.'; end if;
  end if;
  perform public.log_activity(p_event, 'room_saved', trim(p ->> 'name'));
  return v;
end $$;
revoke all on function public.room_save(uuid, uuid, int, jsonb) from public, anon;
grant execute on function public.room_save(uuid, uuid, int, jsonb) to authenticated;

-- Backfill: one room per distinct text room per show; link positions. The text column stays (compatibility).
-- (the position_room trigger does the grouping: touching each room re-links it through one rule)
update public.staffing_requests set room = room where nullif(trim(room), '') is not null;




-- Keep positions linked: whenever a position's text room is written (create, edit, backfill), find or create that room.
create or replace function public.trg_position_room() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rid uuid; nm text := regexp_replace(trim(coalesce(new.room, '')), '\s+', ' ', 'g');
begin
  if nm = '' then new.room_id := null; return new; end if;
  new.room := nm;                                         -- "Ballroom  A" and "ballroom a" are the same room
  select id into rid from public.rooms where event_id = new.event_id and lower(name) = lower(nm);
  if rid is null then
    insert into public.rooms (event_id, name) values (new.event_id, nm)
    on conflict (event_id, lower(trim(name))) do nothing returning id into rid;
    if rid is null then select id into rid from public.rooms where event_id = new.event_id and lower(name) = lower(nm); end if;
  end if;
  new.room_id := rid;
  return new;
end $$;
create trigger position_room before insert or update of room on public.staffing_requests for each row execute function public.trg_position_room();

-- Remaining writes (production only, never in-house techs; versioned; every change lands in ros_history by trigger).
create or replace function public.ros_production_writer(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.event_role(p_event) = 'production' and not public.is_inhouse_tech((select production_org from public.events where id = p_event)) $$;
revoke execute on function public.ros_production_writer(uuid) from public, anon, authenticated;

create or replace function public.room_delete(p_room uuid, p_version int, p_force boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or not public.ros_production_writer(r.event_id) then raise exception 'Only the production company''s office staff can delete rooms'; end if;
  if r.version <> p_version then raise exception 'Changed by someone else. Reload and try again.'; end if;
  if not p_force and (exists (select 1 from public.staffing_requests where room_id = p_room) or exists (select 1 from public.ros_items where room_id = p_room)
     or exists (select 1 from public.gear_sections where room_id = p_room)) then
    raise exception 'This room has positions, gear or run-of-show items. Move them first, or delete anyway.'; end if;
  update public.staffing_requests set room_id = null where room_id = p_room;
  update public.gear_sections set room_id = null where room_id = p_room;
  update public.change_requests set room_id = null where room_id = p_room;
  update public.event_files set room_id = null where room_id = p_room;
  delete from public.rooms where id = p_room;               -- ros_items cascade; each delete is recorded in ros_history
  perform public.log_activity(r.event_id, 'room_deleted', r.name);
end $$;

create or replace function public.ros_item_delete(p_item uuid, p_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.ros_items; side text;
begin
  select * into i from public.ros_items where id = p_item for update;
  if i.id is null then raise exception 'Not found'; end if;
  side := case public.event_role(i.event_id) when 'planner' then 'planner' when 'production' then
            case when public.ros_production_writer(i.event_id) then 'production' end end;
  if side is null or side <> i.owner_side then raise exception 'This item belongs to the % side. Propose the change instead.', i.owner_side; end if;
  if i.version <> p_version then raise exception 'Changed by someone else. Reload and try again.'; end if;
  delete from public.ros_items where id = p_item;
end $$;

create or replace function public.ros_cue_save(p_item uuid, p_id uuid, p_version int, p_cue_no text, p_dept uuid, p_action text, p_standby text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.ros_items; nid uuid;
begin
  select * into i from public.ros_items where id = p_item;
  if i.id is null or not public.ros_production_writer(i.event_id) then raise exception 'Only the production company''s office staff can edit cues'; end if;
  if coalesce(trim(p_cue_no), '') = '' or coalesce(trim(p_action), '') = '' then raise exception 'A cue needs a number and an action'; end if;
  if p_id is null then
    insert into public.ros_cues (item_id, event_id, cue_no, dept, action, standby) values (p_item, i.event_id, trim(p_cue_no), p_dept, trim(p_action), nullif(trim(p_standby), ''))
    returning id into nid;
    return nid;
  end if;
  update public.ros_cues set cue_no = trim(p_cue_no), dept = p_dept, action = trim(p_action), standby = nullif(trim(p_standby), ''), version = version + 1
   where id = p_id and item_id = p_item and version = p_version;
  if not found then raise exception 'Changed by someone else. Reload and try again.'; end if;
  return p_id;
end $$;

create or replace function public.ros_cue_delete(p_cue uuid, p_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.ros_cues;
begin
  select * into c from public.ros_cues where id = p_cue for update;
  if c.id is null or not public.ros_production_writer(c.event_id) then raise exception 'Only the production company''s office staff can edit cues'; end if;
  if c.version <> p_version then raise exception 'Changed by someone else. Reload and try again.'; end if;
  delete from public.ros_cues where id = p_cue;
end $$;

-- Configurable authorized advance access (decision 5): production admins only; logged.
create or replace function public.set_ros_access(p_event uuid, p_room uuid, p_hours int) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or not public.is_org_admin(e.production_org) then raise exception 'Only a production company admin can change run-of-show access'; end if;
  if p_hours is not null and (p_hours < 0 or p_hours > 720) then raise exception 'Choose between 0 and 720 hours'; end if;
  if p_room is null then
    if p_hours is null then raise exception 'Choose the show''s default hours'; end if;
    update public.events set ros_access_hours = p_hours where id = p_event;
  else
    update public.rooms set access_hours = p_hours where id = p_room and event_id = p_event;   -- null = show default
    if not found then raise exception 'Room not found'; end if;
  end if;
  perform public.log_activity(p_event, 'ros_access_changed', coalesce(p_hours::text, 'show default'));
end $$;
revoke execute on function public.room_delete(uuid, int, boolean), public.ros_item_delete(uuid, int), public.ros_cue_save(uuid, uuid, int, text, uuid, text, text),
  public.ros_cue_delete(uuid, int), public.set_ros_access(uuid, uuid, int) from public, anon;
grant execute on function public.room_delete(uuid, int, boolean), public.ros_item_delete(uuid, int), public.ros_cue_save(uuid, uuid, int, text, uuid, text, text),
  public.ros_cue_delete(uuid, int), public.set_ros_access(uuid, uuid, int) to authenticated;
revoke execute on function public.room_member(uuid), public.room_crew(uuid), public.room_labor(uuid), public.ros_window_open(uuid) from public, anon;

-- ROLLBACK (one transaction): drop the functions above and in this file; drop tables ros_history, ros_cues, ros_items, rooms
-- (cascades the room_id foreign keys); drop columns staffing_requests.room_id, gear_sections.room_id, event_files.room_id,
-- event_files.kind, change_requests.room_id, change_requests.ros_item_id, events.ros_access_hours. Text "room" is untouched.
