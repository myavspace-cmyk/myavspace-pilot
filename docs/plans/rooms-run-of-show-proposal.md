# Proposal: structured rooms and run of show (database)

**Status:** proposal for review. **Nothing here is applied.** The draft SQL is in [`rooms-run-of-show.draft.sql`](rooms-run-of-show.draft.sql), outside `supabase/migrations`, so no tool can pick it up. It needs independent database security and concurrency review, then owner approval, as with #48.

## Goal
A room is the unit people actually work in. Every participant should see the same room from their own side, within the existing permissions:

| Linked to a room | Today | Proposed |
|---|---|---|
| Crew positions | free-text `staffing_requests.room` | `room_id` (FK); the text is kept and backfilled |
| Equipment | gear sections per show | `gear_sections.room_id` |
| Floor plans and files | `event_files` per show | `event_files.room_id` + `kind` (`floor_plan`, `stage_plot`, `other`) |
| Run of show | none | `ros_items` per room: doors, sessions, breaks, walk-in, strike |
| Production cues | none | `ros_cues` under an item: cue number, department, action, standby note |
| Change orders | `change_requests` per show | `change_requests.room_id` (optional) |
| Room readiness | none | **Derived, not stored:** crew confirmed, gear ready, floor plan present, run of show set, open changes |

## Interim, without database changes (built in #56, disabled behind `room_details`)
- **Rooms panel:** crew per room with readiness, crew call locations, and a **derived crew window per room and day** (first call to last wrap, from position call times and hours, overnight marked). This is a read-only preview of what a run of show will hold. It is not a run of show: there are no sessions, cues or approvals.
- **Room-name suggestions** on the position create and edit forms (the show's existing names), plus a warning for **probable duplicate rooms** ("Ballroom-A" vs "Ballroom A"), so the text data is clean before the backfill.
- **The room shown on crew calls** (freelancer home, schedule), from each crew member's own position (existing permissions).

## Tables (summary)
- **`rooms`:** `id`, `event_id`, `name` (unique per event, case-insensitive), `floor`, `capacity`, `setup` (theater, classroom, rounds…), `notes`, `sort`, `version`, timestamps.
- **`ros_items`:** `id`, `event_id`, `room_id`, `starts_at`, `ends_at` (`ends_at > starts_at`), `kind`, `title`, `notes`, `owner_dept`, `visibility` (`all` or `production`), `version`, timestamps.
- **`ros_cues`:** `id`, `item_id`, `event_id`, `cue_no` (unique per item), `dept`, `action`, `standby`, `version`.
- **New nullable FK columns:** `staffing_requests.room_id`, `gear_sections.room_id`, `event_files.room_id` (plus `event_files.kind`), `change_requests.room_id`. All `on delete set null`.

## Permissions (row-level security)
Same audiences as today's show data, with no new kinds of access:

| Who | Rooms | Run of show and cues | Floor plans |
|---|---|---|---|
| Production (members) | read and write (writes only via RPCs) | read and write via RPCs; `production`-only items included | read and write |
| Planner | read | read items with `visibility = 'all'`; cues: no | read |
| Labor company (has positions on the show) | read rooms where it has positions | read `all` items in those rooms | read for those rooms |
| Booked freelancer | read rooms of their own bookings | read `all` items in those rooms; cues for their department only | read for those rooms |
| In-house tech | as a booked freelancer | same | same |
| Anyone else | nothing | nothing | nothing |

- **Writes:** only through `security definer` RPCs (`room_save`, `room_delete`, `ros_item_save`, `ros_item_delete`, `ros_cue_save`, `ros_cue_delete`). Each checks `event_role(event_id) = 'production'`. There are no table write grants, matching the platform pattern.
- **Concurrency:** every save takes `p_version`, runs `update … where id = $1 and version = p_version`, and raises "Changed by someone else, reload" if no row matched (optimistic locking; the #48 lesson). Deletes check the version too.
- **Audit:** every write calls `log_activity(event_id, …)`.
- **Room delete:** blocked while positions, gear sections, run-of-show items or open change requests point at the room, unless `p_force` is set, in which case those links are set to null. A room is never deleted silently.

## Room readiness (derived)
Readiness is computed in the app from records the viewer can read, like the tracker (#50):
- crew confirmed (positions filled, for planners);
- gear lines with no shortages;
- at least one floor plan;
- at least one run-of-show item;
- no open change requests tied to the room.

## Rollout
1. **Migration, reviewed and approved:** create tables, policies and RPCs; add nullable columns. Backfill `rooms` from distinct `staffing_requests.room` per event and set `room_id`. This needs no app change, because the text room stays.
2. **App (ships disabled, `room_details`):** the rooms panel switches from text grouping to `rooms`, and production gets a room editor.
3. Run of show and cues editors for production, then read-only views for the other roles.
4. Floor plans per room, and change orders tagged by room.
5. Offline show-day access (separate security review) can then cache a person's rooms, run of show and floor plans.

**Rollback:** the draft includes a rollback (drop the new columns and tables). Before rollback, the backfilled `room_id` can be discarded because the text `room` is untouched.

## Verification before approval
- Isolated rebuild (#49): apply, then run RLS tests for every row in the permissions table (each role, including "anyone else"). Concurrency tests: two saves with the same version, so exactly one wins; delete racing an edit.
- Schema parity fingerprint updated after approval.

## Open questions for the owner
1. Should planners be able to propose run-of-show changes (as a change request), or only read them?
2. Should freelancers see the whole room run of show, or only items in their call window?
3. Do labor companies need cue visibility for their departments?
