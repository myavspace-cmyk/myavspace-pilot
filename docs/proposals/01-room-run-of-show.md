# Proposal 1: Structured, room-specific run of show

**Status:** proposal only. **It needs database changes, so it needs separate founder approval.** Nothing here is built.

## Problem
A production company runs a show room by room: general session, breakouts, ballroom B. Each room has its own cues and times. Today MyAVSpace has:
- `staffing_requests.room` and `offers.location`, which are free text per crew request;
- the run of show and cue sheets as **uploaded files** (`event_files`, optionally tagged with `sheet_date` and `sheet_scope`), plus the printable Show sheet and Day-of pages.

Crew can't see "what happens in my room at 2:15". The day-of page can't show "next cue", and a time change can't notify the people in that room.

## Goals
1. Rooms are first-class per show.
2. Each room has an ordered run of show (segments and cues with times, owners and notes).
3. Crew assigned to a room see that room's run of show on Day-of and the Show sheet.
4. A change to a segment time notifies the people in that room, through the existing notifications.
5. Imported from a spreadsheet or entered by hand. Files stay supported.

**Not in scope:** live show calling or real-time cueing, and automation of AV gear.

## Data model (new tables)
```sql
create table public.event_rooms (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  name text not null check (length(name) between 1 and 80),   -- "Ballroom B"
  floor text, capacity int check (capacity > 0), notes text check (length(notes) <= 2000),
  position int not null default 0,
  unique (event_id, name)
);
create table public.ros_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  room_id uuid not null references public.event_rooms on delete cascade,
  day date not null,
  starts time not null, ends time,                         -- show-local time; same clock as call times
  kind text not null default 'segment' check (kind in ('segment','cue','break','doors','rehearsal','load_in','strike')),
  title text not null check (length(title) between 1 and 140),
  owner_position text,                                      -- "A1", "V1", "LD"
  notes text check (length(notes) <= 2000),
  position int not null default 0,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users
);
alter table public.staffing_requests add column room_id uuid references public.event_rooms on delete set null;  -- keeps the text column
create index on public.ros_items (event_id, room_id, day, starts);
```
- Times use the event's local clock, like `staffing_requests.call_time`; no new time zone handling.
- `staffing_requests.room` (text) stays. `room_id` is optional and filled where a room exists, so nothing breaks.

## Permissions (RLS)
Reuse the existing helpers. There is no new role.
- **select:** `can_view_event(event_id)`, the same rule as `event_files`. Crew and in-house technicians on the show can read. Planners can read only if the production company shares it (`shared_with_planner boolean` on `event_rooms`, default false).
- **insert, update, delete:** production staff of `events.production_org` who aren't in-house technicians (`is_member(production_org) and not is_inhouse_tech(production_org)`), mirroring who edits gear lists and staffing today.
- An audit row goes to `activity` on every change, as the existing actions do.

## App changes
- **Show page:** a new **Rooms and run of show** section (production edits; others read). Rooms list, then per room a day tab and an ordered table. Rows can be duplicated, moved and reordered.
- **Import:** paste or upload CSV, map columns, preview, save. No new parser dependency.
- **Day-of:** the crew card shows the room, the "Now" and "Next" items, and the room's list for the day.
- **Show sheet:** a per-room section, printable.
- **Freelancer dashboard and Schedule:** the room line appears on the call; a link opens that room's run of show.
- **Notifications:** a time change on an item in room R notifies confirmed crew whose request has `room_id = R`. It uses the existing `notifications` table and email trigger, at the same "only says what happened" detail.

## Migration and rollout
1. One migration adds the tables, column, indexes and RLS. It is additive, with no backfill.
2. The UI ships behind the existing Feature Management switch (`ros`), off by default.
3. Pilot with one production company, then turn on for all.

**Rollback:** switch the feature off. The data stays and nothing else reads the new tables. Dropping the tables is possible because no other table depends on them except the nullable `room_id`.

## Tests
- RLS tests for each role: production staff, in-house tech, labor coordinator, freelancer, planner shared and unshared, an outsider.
- Real-render tests for the show page, Day-of and the Show sheet.
- CSV import edge cases.
- Notification targeting by room.

## Open questions for the founder
1. Should planners see the run of show by default?
2. Cue-level detail (every lighting cue), or segments only, for the pilot?
3. Should crew be able to comment on an item?

## Effort
About 4 to 6 engineering days, plus review.
