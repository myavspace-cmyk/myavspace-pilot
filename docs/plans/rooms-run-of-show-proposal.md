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

## Approved decisions
Owner comments: #12 7718965236 (2026-12-15 00:40) and #12 7722109781 decision 5.

> **Correction:** my earlier "Decisions requested" section recommended that planners only *propose* run-of-show changes. That contradicted approval 7718965236, which I had missed. The approved rules below replace it.

| Rule | Approved | How the draft implements it |
|---|---|---|
| Planner | Edits the **planner-owned agenda** and **proposes technical changes** | `ros_items.owner_side`. The planner adds and edits `planner` items (doors, sessions, breaks, walk-in; visibility `all`). Technical items and cues are refused with "Ask production". Technical changes go through change requests tagged with `room_id` + `ros_item_id`. |
| Production | Owns technical items and cues | Edits `production` items and cues only. A planner-owned item is refused with "Propose the change instead". |
| Crew (freelancers and in-house) | **Authorized run of show for assigned rooms** | `all` items in rooms where they have a confirmed booking, plus **their own department's cues**, once the advance-access window opens |
| Labor companies | **Cues for assigned rooms and departments** | `all` items in rooms where they staff positions, plus cues for **the departments they staff in that room**, once the window opens |
| Advance access | **Configurable, authorized** | `events.ros_access_hours` (show default 48 h, 0–720) with a per-room override `rooms.access_hours`, set by production admins (`set_ros_access`, logged). Production and the planner are never restricted. |
| History | — | `ros_history`: append-only, written by trigger on every item and cue insert, update or delete; readable by production and the planner, writable by no user |
| Concurrency | — | `version` on every save; stale saves are refused ("Changed by someone else") |

## Permission matrix (verified in a throwaway local Postgres 16, against the draft as written)
Setup: room A has an audio position (labor company L, crew member 3) and a video position (L, crew member 4). Room B has an audio position (labor company X, crew member 7). Two items in room A: the planner's "Keynote" and production's "Tech rehearsal". Two cues: A1 (audio) and V1 (video).

| Account | Window closed (48 h, first item in about 100 h) | Window open (120 h) |
|---|---|---|
| Planner | 2 items, no cues | 2 items, no cues |
| Production | 2 items, A1 and V1 | 2 items, A1 and V1 |
| Crew, audio, room A | nothing | 2 items, **A1 only** |
| Crew, video, room A | nothing | 2 items, **V1 only** |
| Labor company L (audio and video in A) | nothing | 2 items, A1 and V1 |
| Labor company X (room B only) | nothing | nothing |
| Crew, room B only | nothing | nothing |

Writes:
- **Allowed:** the planner adds an agenda item; the planner edits their own item; production adds a technical item.
- **Refused:** the planner adding a technical item; the planner editing production's item; production editing the planner's item; a stale version.

Per-room override: room A set to 0 h hides it even when the show allows 120 h.

History: 5 rows recorded; a user delete is refused.

Isolated tests: `tests/e2e/rooms-ros.e2e.mjs` in #49 (`ROOMS_SCHEMA=1`).
