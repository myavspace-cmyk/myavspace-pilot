-- DRAFT ONLY: NOT A MIGRATION. Do not move into supabase/migrations or apply without independent DB security and
-- concurrency review and owner approval. Proposal: docs/plans/rooms-run-of-show-proposal.md
begin;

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
insert into public.rooms (event_id, name)
select distinct on (event_id, lower(trim(room))) event_id, trim(room) from public.staffing_requests where nullif(trim(room), '') is not null
on conflict do nothing;
update public.staffing_requests s set room_id = r.id from public.rooms r
where r.event_id = s.event_id and lower(trim(r.name)) = lower(trim(s.room)) and s.room_id is null;


-- ROLLBACK (draft):
-- begin;
-- alter table public.change_requests drop column room_id; alter table public.event_files drop column room_id, drop column kind;
-- alter table public.gear_sections drop column room_id; alter table public.staffing_requests drop column room_id;
-- drop function public.room_save(uuid, uuid, int, jsonb); drop function public.room_member(uuid); drop function public.ros_item_save(uuid, uuid, int, jsonb);
-- drop functions ros_window_open, room_crew, room_labor, trg_ros_history; drop table public.ros_history;
-- alter table public.change_requests drop column ros_item_id; alter table public.events drop column ros_access_hours;
-- drop table public.ros_cues; drop table public.ros_items; drop table public.rooms;
-- commit;

-- Executable version (with the remaining RPCs and the position-room trigger), verified on the full schema:
-- docs/plans/migration-drafts/5-rooms.sql in PR #46.
