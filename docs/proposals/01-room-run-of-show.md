# Proposal 1: Room-specific run of show (revision 3)

**Product:** approved by the founder. **Technical:** this revision is submitted for safeguard review.

Nothing is implemented and no migration is applied. It ships disabled (flag `ros`, `status = 'off'`). Common rules: [00-common-safeguards.md](00-common-safeguards.md).

## Problem (unchanged)
Today rooms are free text (`staffing_requests.room`, `offers.location`), and the run of show is an uploaded file. Crew can't see their room's schedule, and time changes can't reach the right people.

## Architecture
- **Database:** rooms, run-of-show items and delegated access. All writes go through `security definer` RPCs (no direct table writes from clients), which keeps integrity, audit, notifications and concurrency in one transaction.
- **App:**
  - **Show page → Rooms and run of show:** edit and read views.
  - **Import:** CSV with preview.
  - **Day-of:** a "Now and next" card per room.
  - **Show sheet:** a section per room.
  - **Freelancer Schedule and dashboard:** a room link on the call.

## Time semantics (explicit)
- **Each event gets a time zone:** `events.timezone text`, a new nullable column; null means the platform `pilot_settings.timezone`, today America/Chicago.
  - It is validated with `exists (select 1 from pg_timezone_names where name = …)` by the trigger `events_timezone_check`; a plain CHECK can't query.
  - Production admins of the event set it.
  - Existing call times keep their current meaning: they were entered as local wall-clock times in the platform zone, and null keeps exactly that.
- **Items store local wall-clock time:** `day date`, `starts time`, `ends time` (nullable), and `ends_next_day boolean` for overnight (strike 11:00 PM to 3:00 AM).
- **A generated instant is computed in the save RPC:** `starts_at timestamptz = (day + starts) at time zone tz`, and `ends_at` the same way (+1 day when `ends_next_day`). Notifications, "Now and next" and sorting use the instants. Display always uses local wall time with the zone abbreviation.
- **DST:**
  - **Spring-forward gap:** a local time that doesn't exist (2:30 AM on the change day) is **rejected** with "This time doesn't exist on <date> in <zone> (clocks move forward)". The test compares `(day+starts) at time zone tz at time zone tz` against the input.
  - **Fall-back overlap:** an ambiguous 1:30 AM is **accepted as the first occurrence** (daylight time), shown with its abbreviation ("1:30 AM CDT"). The editor offers "second 1:30 AM (CST)", stored as `fold smallint` (0 or 1), which the RPC applies by adding the offset difference.
- **Validation:** `ends` must be after `starts` (taking `ends_next_day` into account). Each item is at most 24 hours, and each day is within the show window (prep day through return day).

## Database design (new migration `2026121xxxxxxx_ros.sql`, not applied)
```sql
alter table public.events add column timezone text;   -- validated by trigger against pg_timezone_names

create table public.event_rooms (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  floor text check (length(floor) <= 40), capacity int check (capacity between 1 and 100000),
  notes text check (length(notes) <= 2000), position int not null default 0,
  ros_version int not null default 0,                       -- optimistic concurrency per room
  unique (event_id, id)                                     -- target for composite FKs
);
create unique index event_rooms_name_uq on public.event_rooms (event_id, lower(name));
create table public.ros_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null, room_id uuid not null,
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete cascade,   -- an item can't point at another show's room
  day date not null, starts time not null, ends time, ends_next_day boolean not null default false, fold smallint not null default 0 check (fold in (0,1)),
  starts_at timestamptz not null, ends_at timestamptz,
  kind text not null check (kind in ('segment','cue','break','doors','rehearsal','load_in','strike')),
  title text not null check (length(btrim(title)) between 1 and 140),
  owner_position text check (length(owner_position) <= 40), notes text check (length(notes) <= 2000),
  position int not null, updated_at timestamptz not null default now(), updated_by uuid references auth.users,
  check (ends_at is null or ends_at > starts_at), check (ends_at is null or ends_at - starts_at <= interval '24 hours')
);
create index on public.ros_items (event_id, room_id, starts_at);

alter table public.staffing_requests add column room_id uuid;
alter table public.staffing_requests add constraint staffing_requests_room_fk
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete set null (room_id);   -- PG 17: nulls only room_id

create table public.ros_access (                            -- delegated access per show
  event_id uuid not null references public.events on delete cascade,
  org_id uuid not null references public.orgs on delete cascade,
  level text not null check (level in ('viewer','editor')),
  granted_by uuid not null references auth.users, granted_at timestamptz not null default now(),
  primary key (event_id, org_id)
);
create table public.ros_notify_log (                        -- deduplication of room notifications
  user_id uuid not null references auth.users on delete cascade, room_id uuid not null references public.event_rooms on delete cascade,
  day date not null, last_sent timestamptz not null, primary key (user_id, room_id, day)
);
-- feature flag, shipped off
insert into public.feature_flags (key, name, description, routes, status) values ('ros','Run of show','Room-specific run of show','{}','off');
```
- RLS is enabled on all four tables. `revoke insert, update, delete … from authenticated`: writes happen only through RPCs.
- The existing `staffing_requests.room` text column stays. `room_id` is optional.

## Permission matrix
| Who | Rooms and items: read | Rooms and items: edit | Grant access | Notes |
|---|---|---|---|---|
| Production admin of the event's company | yes | yes | yes | |
| Production staff (non-admin, not an in-house tech) | yes | yes | no | same group that edits gear and staffing today |
| Production in-house technician | only rooms they're booked in | no | no | as they see only their own bookings today |
| Labor coordinator of a routed labor company | yes (`viewer`) by default for rooms where it has requests | only with `ros_access = editor` | no | |
| Confirmed crew (freelancer or labor staff) | only rooms of their confirmed requests | no | no | |
| Planner of the event | only with `ros_access` for the planner org | only with `editor` | no | default **not shared** |
| Anyone else, or flag off | no | no | no | |

**Implementation:**
- **Read:** `public.ros_can_read(event, room)` (security definer, stable) combines `event_role`, `is_inhouse_tech`, `ros_access`, and confirmed offers joined to `staffing_requests.room_id`.
- **Edit:** `public.ros_can_edit(event)`.
- **Both** include `feature_enabled('ros', auth.uid())`.

## RPCs (all security definer, `search_path = ''`, caller checks first)
- `ros_room_save(event, room_id|null, name, floor, capacity, notes)`: create or update a room. Checks the editor, writes an `activity` row.
- `ros_room_delete(event, room, expected_version)`: refuses while staffing requests reference the room, unless `p_detach = true`.
- `ros_items_replace(event, room, day, expected_version, items jsonb)`: **the only way to change items.**
  1. `select … from event_rooms where (event_id, id) = (…) for update`, which serializes edits per room.
  2. If `ros_version <> expected_version`, raise `CONFLICT` and the app shows "Someone changed this room's run of show. Reload to see their changes."
  3. Validate every item (types, lengths, time rules above, at most 300 items per room-day), compute instants, and replace the day's items.
  4. Bump `ros_version`, write one `activity` row with a summary of changes, and fan out notifications (below), all in the same transaction.
- `ros_access_set(event, org, level|null)`: production admins only. The org must be the planner or a labor org routed on this event; anything else is rejected.
- **Grants:** these four to `authenticated`. Helpers such as `ros_notify` have no client grant.

## Notifications (room-targeted, deduplicated, transactional)
- **Recipients:** confirmed crew whose offer's request has `(event_id, room_id)` equal to the changed room and `work_date` equal to the changed day, plus the labor coordinators of those requests' labor orgs.
- **Only when it matters:** a save that changes any `starts_at` or `ends_at` within 7 days ahead.
- **Deduplicated:** at most one notification per (user, room, day) per 30 minutes, enforced by `ros_notify_log` with `insert … on conflict … do update … where last_sent < now() - interval '30 minutes'`. Edits inside the window update nothing.
- **Content:** "Run of show updated: <room>, <day>", linking to the room. Uses the existing `notify_user` and email pipeline with the same privacy rules: no times or details in email.

## Import (CSV)
- Parsed **in the server action**, not in the database. Rules:
  - at most 300 rows and 256 KB;
  - the header map is chosen in the UI;
  - each row validated with the same rules as the RPC;
  - a preview shows per-row errors.
- Nothing is saved until "Import". Then `ros_items_replace` runs with the current `expected_version`, so concurrent edits produce a conflict, never an overwrite.
- Formula-looking cells (`=`, `+`, `-`, `@` at the start) are stored as text and never evaluated. The same protection applies on export.

## Testing (in addition to the common strategy)
- **SQL tests for each row of the permission matrix, including negatives:**
  - an editor of show A can't write show B's room;
  - a `ros_items` row can't reference another event's room (FK violation);
  - `staffing_requests.room_id` can't point at another event's room;
  - deleting a room nulls only `room_id`;
  - an in-house tech can't read other rooms;
  - a planner without access sees nothing;
  - with the flag off, every read and write is denied.
- **Concurrency:** two sessions with the same `expected_version`; the second gets CONFLICT. A `for update` lock-wait test.
- **Time:** spring-forward gap rejected; fall-back fold 0 and 1 give different instants; an overnight item; a show in a non-platform zone.
- **Notifications:** one per user per window; none for crew in other rooms; none for past days; the transaction rolls back cleanly on a forced error.
- **Import:** oversize, bad rows and formula cells.
- **Real render tests:** the show page editor and viewer for each role, Day-of "Now and next" with a fixed clock, and the Show sheet.

## Rollback
1. Flag `off`: reads and writes stop.
2. Revert the code.
3. `rollback/…_ros_rollback.sql`:
   - drops the RPCs, `ros_notify_log`, `ros_access`, `ros_items` and `event_rooms`;
   - drops the `staffing_requests.room_id` constraint and column;
   - drops `events.timezone`;
   - deletes the flag row.

The rollback is tested in the dry-run. Export first if the data is to be kept.

## Resource usage
- Pilot: under 5,000 rows a year.
- Notification volume: bounded by the 30-minute dedup.
- No storage, no new services.
- Engineering: about 5 to 7 days.

## Revision 3 (answers to comment 7655140857; supersedes earlier sections where they differ)
- **Room-specific delegation:**
  - `ros_access` gains `room_id uuid null`, with a composite FK `(event_id, room_id) → event_rooms(event_id, id)`. `null` means the whole show; a value means that room only. The primary key becomes `(event_id, org_id, coalesce(room_id, '00000000-0000-0000-0000-000000000000'))` through a unique index.
  - `ros_can_edit(event, room)` and `ros_can_read(event, room)` take the room. An editor delegated for room A can't touch room B (negative test).
- **Delegated orgs are re-validated on every use, not only when granted.** A delegation counts only while its org is still the event's planner org, or a labor org with a `staffing_requests` row on this event. The caller must also still be a member of that org (`is_member`), and labor orgs additionally `handles_crew`. A stale delegation is ignored and can be cleaned up by the production admin.
- **The DST fold algorithm is explicit:**
  1. Local wall time `t` on day `d` in zone `z`. Candidate instants are `(d + t) at time zone z` computed with the offset before and after the transition: `o1` is the offset at `(d + t - interval '3 hours') at time zone z`, and `o2` is the offset at `(d + t + interval '3 hours') at time zone z`.
  2. A candidate is **valid** when converting it back gives `t` in local time. With 0 valid candidates the time is in a gap and is **rejected**. With 1, it is used. With 2 (an overlap), `fold = 0` uses the earlier instant (the first occurrence) and `fold = 1` the later one.
  3. **Start and end are resolved independently,** with `start_fold` and `end_fold`. The end is resolved on `d + 1` when `ends_next_day`. `ends_at` must be after `starts_at` after resolution, and at most 24 hours later.
- **Time zone changes:** changing `events.timezone` goes through `ros_event_tz_set(event, tz, expected_versions jsonb)` (production admin only).
  - It locks **every** `event_rooms` row of the event (`for update`, ordered by id to avoid deadlocks) and checks each room's version.
  - It recomputes all instants, keeping local wall times. Items that become invalid (in a gap) **make the whole change fail**, listing them, so nothing is half-converted.
  - It bumps the versions and writes one audit row.
  - Notifications follow the time-change rules below: an instant that moved counts as a change.
- **Notification semantics, exactly:**
  - **Who:** confirmed crew of the room and day, plus that request's labor coordinators.
  - **When it applies:** an item's `starts_at` or `ends_at` changed, and the item's interval `[starts_at, ends_at]` intersects `[now(), now() + 7 days]`. This includes items **in progress now**, and overnight items whose start was yesterday but whose end is still ahead.
  - **Which day:** the deduplication day is the item's **local start day**, so an overnight item notifies once under its start day.
  - **Deleted items** count as changes. Title-only edits don't notify.
- **Every mutation is audited:** room create, update and delete, items replace, access grant and revoke, and the time zone change. Each writes one `activity` row (actor, action, a JSON summary of changed fields) **in the same transaction**. There is no write path without an audit row, and tests assert this for every RPC.
