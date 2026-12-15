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

create table public.ros_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  kind text not null check (kind in ('doors','session','break','walk_in','strike','other')),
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
create policy ros_items_select on public.ros_items for select using (
  public.room_member(room_id) and (visibility = 'all' or public.event_role(event_id) = 'production'));
create policy ros_cues_select on public.ros_cues for select using (
  public.event_role(event_id) = 'production'
  or exists (select 1 from public.ros_items i join public.staffing_requests s on s.room_id = i.room_id join public.offers o on o.request_id = s.id
             join public.av_positions p on p.id = s.position_id
             where i.id = ros_cues.item_id and i.visibility = 'all' and o.freelancer_id = auth.uid() and o.status = 'confirmed' and p.department_id = ros_cues.dept));

-- Writes: production only, versioned (optimistic locking), audited. Example; the item and cue RPCs follow the same shape.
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

commit;

-- ROLLBACK (draft):
-- begin;
-- alter table public.change_requests drop column room_id; alter table public.event_files drop column room_id, drop column kind;
-- alter table public.gear_sections drop column room_id; alter table public.staffing_requests drop column room_id;
-- drop function public.room_save(uuid, uuid, int, jsonb); drop function public.room_member(uuid);
-- drop table public.ros_cues; drop table public.ros_items; drop table public.rooms;
-- commit;
