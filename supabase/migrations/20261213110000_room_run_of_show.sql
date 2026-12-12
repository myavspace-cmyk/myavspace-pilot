-- Room-specific run of show (feature "ros", ships OFF). NOT APPLIED: needs separate exact migration approval.
-- Depends on 20261213100000_workspaces_flag.sql (feature_on). All writes go through the RPCs below (table writes are
-- revoked); every RPC checks the caller, the flag and the role first, and writes an activity row in the same transaction.

insert into public.feature_flags (key, name, description, routes, status, allow_users, rollout_pct)
values ('ros', 'Run of show', 'Room-specific run of show', '{}', 'off', '{}', 100) on conflict (key) do nothing;

-- ---------- Event time zone (null = platform time zone, today's meaning) ----------
alter table public.events add column if not exists timezone text;
create or replace function public.ros_tz_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.timezone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone %', new.timezone; end if;
  -- Only ros_event_tz_set() may change it (it locks every room and recomputes all items). The trigger runs as the caller,
  -- so inside that SECURITY DEFINER function current_user is its owner; any client role (anon, authenticated) is refused.
  -- No setting the caller controls is consulted.
  if new.timezone is distinct from (case when tg_op = 'UPDATE' then old.timezone else null end)
     and current_user in ('anon', 'authenticated') then
    raise exception 'Change the time zone from the run of show (it recomputes every room)'; end if;
  return new;
end $$;
drop trigger if exists events_tz_guard on public.events;
create trigger events_tz_guard before insert or update of timezone on public.events for each row execute function public.ros_tz_guard();

-- Internal (no client grant): the show's time zone for RPCs that already checked the caller.
create or replace function public.ros_event_tz_internal(p_event uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select e.timezone from public.events e where e.id = p_event),
                  (select value from public.pilot_settings where key = 'timezone'), 'America/Chicago') $$;

-- ---------- Tables ----------
create table public.event_rooms (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  floor text check (length(floor) <= 40), capacity int check (capacity between 1 and 100000),
  notes text check (length(notes) <= 2000), position int not null default 0,
  ros_version int not null default 0,
  unique (event_id, id)
);
create unique index event_rooms_name_uq on public.event_rooms (event_id, lower(name));

create table public.ros_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null, room_id uuid not null,
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete cascade,
  day date not null, starts time not null, ends time, ends_next_day boolean not null default false,
  start_fold smallint not null default 0 check (start_fold in (0, 1)), end_fold smallint not null default 0 check (end_fold in (0, 1)),
  starts_at timestamptz not null, ends_at timestamptz,
  kind text not null check (kind in ('segment','cue','break','doors','rehearsal','load_in','strike')),
  title text not null check (length(btrim(title)) between 1 and 140),
  owner_position text check (length(owner_position) <= 40), notes text check (length(notes) <= 2000),
  position int not null, updated_at timestamptz not null default now(), updated_by uuid references auth.users,
  check (ends is not null or not ends_next_day),
  check (ends_at is null or (ends_at > starts_at and ends_at - starts_at <= interval '24 hours'))
);
create index ros_items_room_idx on public.ros_items (event_id, room_id, starts_at);

alter table public.staffing_requests add column if not exists room_id uuid;
alter table public.staffing_requests add constraint staffing_requests_room_fk
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete set null (room_id);
create index staffing_requests_room_idx on public.staffing_requests (event_id, room_id) where room_id is not null;

-- Delegation: whole show (room_id null) or one room. Re-validated on every use (see ros_delegation_valid).
create table public.ros_access (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  room_id uuid,
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete cascade,
  org_id uuid not null references public.orgs on delete cascade,
  level text not null check (level in ('viewer','editor')),
  granted_by uuid not null references auth.users, granted_at timestamptz not null default now()
);
create unique index ros_access_uq on public.ros_access (event_id, org_id, coalesce(room_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.ros_notify_log (
  user_id uuid not null references auth.users on delete cascade,
  room_id uuid not null references public.event_rooms on delete cascade,
  day date not null, last_sent timestamptz not null, primary key (user_id, room_id, day)
);

alter table public.event_rooms enable row level security;
alter table public.ros_items enable row level security;
alter table public.ros_access enable row level security;
alter table public.ros_notify_log enable row level security;
revoke all on public.event_rooms, public.ros_items, public.ros_access, public.ros_notify_log from public, anon, authenticated;
grant select on public.event_rooms, public.ros_items, public.ros_access to authenticated;   -- reads only, through the policies below

-- ---------- Permission helpers ----------
-- A delegation counts only while its org is still on this show (the planner org, or a labor org with a request on the
-- event) AND the caller is still a member of that org (labor orgs: also handles crew).
create or replace function public.ros_delegation_valid(p_event uuid, p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_member(p_org) and (
    exists (select 1 from public.events e where e.id = p_event and e.planner_org = p_org)
    or (exists (select 1 from public.staffing_requests r where r.event_id = p_event and r.labor_org = p_org) and public.handles_crew(p_org)))
$$;
create or replace function public.ros_is_producer(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and public.is_member(e.production_org) and not public.is_inhouse_tech(e.production_org))
$$;
create or replace function public.ros_can_edit(p_event uuid, p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('ros') and (public.ros_is_producer(p_event) or exists (
    select 1 from public.ros_access a where a.event_id = p_event and a.level = 'editor'
      and (a.room_id is null or a.room_id = p_room) and public.ros_delegation_valid(p_event, a.org_id)))
$$;
create or replace function public.ros_can_read(p_event uuid, p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('ros') and (
    public.ros_is_producer(p_event)
    or exists (select 1 from public.ros_access a where a.event_id = p_event and (a.room_id is null or a.room_id = p_room) and public.ros_delegation_valid(p_event, a.org_id))
    -- labor coordinators: rooms where their org has requests
    or exists (select 1 from public.staffing_requests r where r.event_id = p_event and r.room_id = p_room and r.labor_org is not null and public.handles_crew(r.labor_org))
    -- confirmed crew (freelancers and in-house technicians): only rooms of their own confirmed requests
    or exists (select 1 from public.offers o join public.staffing_requests r on r.id = o.request_id
               where o.event_id = p_event and r.room_id = p_room and o.freelancer_id = (select auth.uid()) and o.status = 'confirmed'))
$$;
-- Client-callable: the time zone only for someone who may read at least one room of the show (flag included).
create or replace function public.ros_event_tz(p_event uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when public.feature_on('ros') and (public.ros_is_producer(p_event)
    or exists (select 1 from public.event_rooms r where r.event_id = p_event and public.ros_can_read(p_event, r.id)))
  then public.ros_event_tz_internal(p_event) end $$;
create policy event_rooms_select on public.event_rooms for select to authenticated using (public.ros_can_read(event_id, id));
create policy ros_items_select on public.ros_items for select to authenticated using (public.ros_can_read(event_id, room_id));
create policy ros_access_select on public.ros_access for select to authenticated using (public.feature_on('ros') and public.ros_is_producer(event_id));

-- ---------- Time resolution: explicit DST algorithm ----------
-- Local wall time t on day d in zone z. Candidates use the UTC offsets 3 hours before and after; a candidate is valid
-- when it maps back to the same local time. 0 valid = gap (rejected); 1 = used; 2 = overlap (fold 0 earlier, 1 later).
create or replace function public.ros_resolve(p_day date, p_time time, p_tz text, p_fold smallint) returns timestamptz
language plpgsql immutable set search_path = '' as $$
declare ts timestamp := p_day + p_time; a timestamptz; o1 interval; o2 interval; c timestamptz[] := '{}'; x timestamptz;
begin
  a := ts at time zone p_tz;                                                         -- an instant near the wall time
  o1 := ((a - interval '3 hours') at time zone p_tz) - ((a - interval '3 hours') at time zone 'UTC');   -- UTC offset 3 h before
  o2 := ((a + interval '3 hours') at time zone p_tz) - ((a + interval '3 hours') at time zone 'UTC');   -- and 3 h after
  foreach x in array array[(ts - o1) at time zone 'UTC', (ts - o2) at time zone 'UTC'] loop
    if (x at time zone p_tz) = ts and not (x = any(c)) then c := c || x; end if;
  end loop;
  if cardinality(c) = 0 then raise exception 'ROS_GAP: % % does not exist in % (clocks move forward)', p_day, p_time, p_tz; end if;
  select array_agg(v order by v) into c from unnest(c) v;
  return c[least(p_fold + 1, cardinality(c))];
end $$;

-- ---------- Notifications (room-targeted, deduplicated, same transaction) ----------
create or replace function public.ros_notify(p_event uuid, p_room uuid, p_day date, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in
    select distinct o.freelancer_id from public.offers o join public.staffing_requests r on r.id = o.request_id
      where o.event_id = p_event and r.room_id = p_room and r.work_date = p_day and o.status = 'confirmed'
    union
    select distinct m.user_id from public.staffing_requests r join public.memberships m on m.org_id = r.labor_org
      where r.event_id = p_event and r.room_id = p_room and r.work_date = p_day and (m.role = 'admin' or m.department = 'labor' or r.labor_org <> (select production_org from public.events where id = p_event))
  loop
    insert into public.ros_notify_log as l (user_id, room_id, day, last_sent) values (u, p_room, p_day, now())
      on conflict (user_id, room_id, day) do update set last_sent = now() where l.last_sent < now() - interval '30 minutes';
    if found then perform public.notify_user(u, p_event, 'ros_changed', p_title, '/events/' || p_event::text || '?room=' || p_room::text); end if;
  end loop;
end $$;

-- ---------- RPCs ----------
create or replace function public.ros_room_save(p_event uuid, p_room uuid, p_name text, p_floor text, p_capacity int, p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  perform 1 from public.events where id = p_event for update;                      -- serialize room changes per event
  if p_room is null then
    if not public.ros_is_producer(p_event) then raise exception 'Only the production company can add rooms'; end if;
    insert into public.event_rooms (event_id, name, floor, capacity, notes, position)
      values (p_event, btrim(p_name), nullif(btrim(p_floor), ''), p_capacity, nullif(btrim(p_notes), ''),
              coalesce((select max(position) + 1 from public.event_rooms where event_id = p_event), 0)) returning id into v;
    insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_room_added', btrim(p_name));
  else
    if not public.ros_can_edit(p_event, p_room) then raise exception 'Not allowed'; end if;
    update public.event_rooms set name = btrim(p_name), floor = nullif(btrim(p_floor), ''), capacity = p_capacity, notes = nullif(btrim(p_notes), ''),
      ros_version = ros_version + 1 where event_id = p_event and id = p_room returning id into v;
    if v is null then raise exception 'Room not found'; end if;
    insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_room_updated', btrim(p_name));
  end if;
  return v;
end $$;

create or replace function public.ros_room_delete(p_event uuid, p_room uuid, p_detach boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  if not public.ros_is_producer(p_event) then raise exception 'Only the production company can remove rooms'; end if;
  perform 1 from public.events where id = p_event for update;
  select name into n from public.event_rooms where event_id = p_event and id = p_room for update;
  if n is null then raise exception 'Room not found'; end if;
  if not p_detach and exists (select 1 from public.staffing_requests where event_id = p_event and room_id = p_room) then
    raise exception 'Crew requests use this room. Detach them first.'; end if;
  delete from public.event_rooms where event_id = p_event and id = p_room;   -- items cascade; requests keep their text room, room_id -> null
  insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_room_removed', n);
end $$;

-- Replace one room-day's items. p_items: [{starts:"HH:MM", ends:"HH:MM"|null, ends_next_day, start_fold, end_fold, kind, title, owner_position, notes}]
create or replace function public.ros_items_replace(p_event uuid, p_room uuid, p_day date, p_expected_version int, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare tz text; it jsonb; i int := 0; s timestamptz; e timestamptz; cur int; changed boolean := false; nm text;
        old_t text; new_t text; lo timestamptz; hi timestamptz;
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  if not public.ros_can_edit(p_event, p_room) then raise exception 'Not allowed'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 300 then raise exception 'Up to 300 items per room and day'; end if;
  select ros_version, name into cur, nm from public.event_rooms where event_id = p_event and id = p_room for update;
  if cur is null then raise exception 'Room not found'; end if;
  if cur <> p_expected_version then raise exception 'ROS_CONFLICT: someone changed this room. Reload to see their changes.'; end if;
  tz := public.ros_event_tz_internal(p_event);
  select string_agg(starts_at::text || '/' || coalesce(ends_at::text, ''), ',' order by starts_at, ends_at), min(starts_at), max(coalesce(ends_at, starts_at))
    into old_t, lo, hi from public.ros_items where event_id = p_event and room_id = p_room and day = p_day;
  delete from public.ros_items where event_id = p_event and room_id = p_room and day = p_day;
  for it in select * from jsonb_array_elements(p_items) loop
    s := public.ros_resolve(p_day, (it->>'starts')::time, tz, coalesce((it->>'start_fold')::smallint, 0::smallint));
    e := case when nullif(it->>'ends', '') is null then null
              else public.ros_resolve(p_day + (case when coalesce((it->>'ends_next_day')::boolean, false) then 1 else 0 end), (it->>'ends')::time, tz, coalesce((it->>'end_fold')::smallint, 0::smallint)) end;
    insert into public.ros_items (event_id, room_id, day, starts, ends, ends_next_day, start_fold, end_fold, starts_at, ends_at, kind, title, owner_position, notes, position, updated_by)
      values (p_event, p_room, p_day, (it->>'starts')::time, nullif(it->>'ends', '')::time, coalesce((it->>'ends_next_day')::boolean, false),
              coalesce((it->>'start_fold')::smallint, 0::smallint), coalesce((it->>'end_fold')::smallint, 0::smallint), s, e,
              coalesce(it->>'kind', 'segment'), btrim(it->>'title'), nullif(btrim(it->>'owner_position'), ''), nullif(btrim(it->>'notes'), ''), i, (select auth.uid()));
    i := i + 1;
  end loop;
  update public.event_rooms set ros_version = ros_version + 1 where event_id = p_event and id = p_room;
  insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_items_replaced', nm || ' · ' || p_day::text || ' · ' || i || ' items');
  -- Notify when any time changed (or an item was added/removed) and the room-day's old or new span is in progress or
  -- within the next 7 days (covers overnight items still running). Title-only edits don't notify.
  select string_agg(starts_at::text || '/' || coalesce(ends_at::text, ''), ',' order by starts_at, ends_at),
         least(lo, min(starts_at)), greatest(hi, max(coalesce(ends_at, starts_at)))
    into new_t, lo, hi from public.ros_items where event_id = p_event and room_id = p_room and day = p_day;
  changed := old_t is distinct from new_t and hi >= now() and lo <= now() + interval '7 days';
  if changed then perform public.ros_notify(p_event, p_room, p_day, 'Run of show updated: ' || nm || ', ' || to_char(p_day, 'Dy Mon DD')); end if;
  return cur + 1;
end $$;

create or replace function public.ros_access_set(p_event uuid, p_room uuid, p_org uuid, p_level text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  if not exists (select 1 from public.events e where e.id = p_event and exists (select 1 from public.memberships m where m.org_id = e.production_org and m.user_id = (select auth.uid()) and m.role = 'admin'))
    then raise exception 'Only a production admin can share the run of show'; end if;
  if not (exists (select 1 from public.events e where e.id = p_event and e.planner_org = p_org)
          or exists (select 1 from public.staffing_requests r where r.event_id = p_event and r.labor_org = p_org))
    then raise exception 'That company is not on this show'; end if;
  if p_room is not null and not exists (select 1 from public.event_rooms where event_id = p_event and id = p_room) then raise exception 'Room not found'; end if;
  delete from public.ros_access where event_id = p_event and org_id = p_org and room_id is not distinct from p_room;
  if p_level is not null then
    if p_level not in ('viewer','editor') then raise exception 'Bad level'; end if;
    insert into public.ros_access (event_id, room_id, org_id, level, granted_by) values (p_event, p_room, p_org, p_level, (select auth.uid()));
  end if;
  insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_access_set', coalesce(p_level, 'removed'));
end $$;

-- Time zone change: locks the event and every room (by id), checks each room's version, recomputes all instants keeping
-- local wall times; any item that falls in a DST gap fails the whole change.
create or replace function public.ros_event_tz_set(p_event uuid, p_tz text, p_expected jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare rm record; it record; n int := 0;
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  if not exists (select 1 from public.events e where e.id = p_event and exists (select 1 from public.memberships m where m.org_id = e.production_org and m.user_id = (select auth.uid()) and m.role = 'admin'))
    then raise exception 'Only a production admin can change the time zone'; end if;
  perform 1 from public.events where id = p_event for update;
  for rm in select id, ros_version from public.event_rooms where event_id = p_event order by id for update loop
    if (p_expected ->> rm.id::text)::int is distinct from rm.ros_version then raise exception 'ROS_CONFLICT: a room changed. Reload and try again.'; end if;
  end loop;
  update public.events set timezone = p_tz where id = p_event;
  for it in select * from public.ros_items where event_id = p_event for update loop
    update public.ros_items set starts_at = public.ros_resolve(it.day, it.starts, p_tz, it.start_fold),
      ends_at = case when it.ends is null then null else public.ros_resolve(it.day + (case when it.ends_next_day then 1 else 0 end), it.ends, p_tz, it.end_fold) end
      where id = it.id;
    n := n + 1;
  end loop;
  update public.event_rooms set ros_version = ros_version + 1 where event_id = p_event;
  insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_timezone_set', p_tz || ' · ' || n || ' items recomputed');
  for rm in select distinct room_id, day from public.ros_items where event_id = p_event and coalesce(ends_at, starts_at) >= now() and starts_at <= now() + interval '7 days' loop
    perform public.ros_notify(p_event, rm.room_id, rm.day, 'Run of show times changed (time zone)');
  end loop;
end $$;

-- Crew room assignment: production staff (not in-house technicians) put a crew request in a room of the same show,
-- or clear it. The composite (event, room) foreign key also guarantees the room belongs to the request's show.
create or replace function public.ros_assign_room(p_event uuid, p_request uuid, p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare pos text; rn text;
begin
  if (select auth.uid()) is null or not public.feature_on('ros') then raise exception 'Run of show is off'; end if;
  if not public.ros_is_producer(p_event) then raise exception 'Only the production company can assign rooms'; end if;
  perform 1 from public.events where id = p_event for update;
  select position into pos from public.staffing_requests where id = p_request and event_id = p_event for update;
  if pos is null then raise exception 'Crew request not found'; end if;
  if p_room is not null then
    select name into rn from public.event_rooms where event_id = p_event and id = p_room;
    if rn is null then raise exception 'Room not found'; end if;
  end if;
  update public.staffing_requests set room_id = p_room where id = p_request and event_id = p_event;
  insert into public.activity (event_id, actor, action, detail) values (p_event, (select auth.uid()), 'ros_room_assigned', pos || ' -> ' || coalesce(rn, 'no room'));
end $$;

revoke execute on function public.ros_tz_guard(), public.ros_event_tz(uuid), public.ros_event_tz_internal(uuid), public.ros_delegation_valid(uuid, uuid), public.ros_is_producer(uuid),
  public.ros_can_edit(uuid, uuid), public.ros_can_read(uuid, uuid), public.ros_resolve(date, time, text, smallint), public.ros_notify(uuid, uuid, date, text),
  public.ros_room_save(uuid, uuid, text, text, int, text), public.ros_room_delete(uuid, uuid, boolean), public.ros_items_replace(uuid, uuid, date, int, jsonb),
  public.ros_access_set(uuid, uuid, uuid, text), public.ros_event_tz_set(uuid, text, jsonb), public.ros_assign_room(uuid, uuid, uuid) from public, anon;
revoke execute on function public.ros_notify(uuid, uuid, date, text), public.ros_tz_guard(), public.ros_event_tz_internal(uuid) from authenticated;
grant execute on function public.ros_room_save(uuid, uuid, text, text, int, text), public.ros_room_delete(uuid, uuid, boolean),
  public.ros_items_replace(uuid, uuid, date, int, jsonb), public.ros_access_set(uuid, uuid, uuid, text), public.ros_event_tz_set(uuid, text, jsonb),
  public.ros_can_edit(uuid, uuid), public.ros_can_read(uuid, uuid), public.ros_event_tz(uuid), public.ros_assign_room(uuid, uuid, uuid) to authenticated;
