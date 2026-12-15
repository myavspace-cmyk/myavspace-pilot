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

## Decisions requested (one at a time, with recommendations)

### Question 1: Can planners propose run-of-show changes, or only read them?
**Recommendation: planners propose through the existing change-request flow; production edits.**

The run of show drives crew calls, gear and cost, so only production writes it. A planner's change becomes a change request tagged with the room (`change_requests.room_id`). Production prices it if needed, and on approval production updates the run of show. One audit trail, one approval path, nothing new to secure.

- *Example:* the keynote moves from 9:00 to 8:30 in Ballroom A. The planner opens "Request a change" from the run-of-show item, prefilled with the item and the room. Production sees that the 30 minutes earlier means 2 crew calls move earlier and 1 extra hour of A1 overtime. It sends a priced change, the planner approves, and production updates the item. Crew are notified through the existing call-change flow.
- *Alternative, not recommended:* planners edit items directly. That's faster, but crew calls and costs could change without production knowing.

### Question 2: Do freelancers see the whole room run of show, or only their call window?
**Recommendation: the whole room run of show for rooms where they are booked, `all` items only, with their call window highlighted.**

Crew need context: who is on stage before them, when doors open, when strike starts. Items marked `production` (internal notes, VIP movements) stay hidden.

- *Example:* a V1 booked 12:00–20:00 in Ballroom A sees the full Ballroom A schedule (doors 7:30, keynote 9:00, lunch 12:00, panels 13:00, strike 18:00) with 12:00–20:00 highlighted. They don't see Ballroom B or production-only items such as "Client CEO arrives 8:45, side door".
- *Option:* if a client requires it, a show-level setting "crew see their call window only". Off by default.

### Question 3: Do labor companies get cue visibility for their departments?
**Recommendation: yes, read-only, for their own departments in rooms where they have positions, and only from 48 hours before the room's first call.**

Labor coordinators staff and brief crew. Seeing the cues their people will run (for example audio cues for an A1 they supply) lets them send the right person and brief them. Cues for other departments stay hidden, and so do production-only cues.

- *Example:* Lakeside Labor supplies the A1 and A2 in Ballroom A. Two days before the show, its coordinator sees the 14 audio cues (walk-in music, mic 1 live, video playback audio) but not the lighting or video cues. It briefs its A2 on the panel mic changes.
- *Why 48 h:* cues change late and some are client-confidential (product reveals). A short window limits exposure. Production can share earlier per room if it wants.

## Ownership, editing, viewing and change history

| Record | Owner | Who edits | Who views | Change history |
|---|---|---|---|---|
| Room | The show's production company | Production admins and production staff with a coordinator role (new `rooms` permission; default: admins plus the labor and warehouse departments) | Production; the planner; labor companies and booked crew for rooms where they have positions | `log_activity` per save/delete, plus `rooms.version`; deletes blocked while linked unless forced (links set to null, logged) |
| Run-of-show item | Production | Same as rooms | `all` items: planner and anyone with a position in the room; `production` items: production only | Every save stores the previous values in `ros_history` (item id, version, before, after, actor, time). Shown as "changed 3 times · last by Dana, 14:02" |
| Cue | Production | Same as rooms | Production; booked crew and labor companies for their own departments (labor: from 48 h before) | Same `ros_history`, so a cue number or action change is traceable |
| Floor plan or stage plot | Production uploads; the planner may upload `floor_plan` drafts for production to accept | Uploader (and production admins) | Same audience as the room | `event_files` row history plus `log_activity`; replaced files are kept, marked superseded |
| Room on a position, gear section or change request | Whoever owns that record today | Unchanged | Unchanged | Existing logs |

- **Who decides:** production is the single owner of rooms and run of show. The planner influences them through change requests (Q1). Labor companies and crew only read.
- **History is append-only:** `ros_history` has no update or delete grants. It is written by trigger, so no RPC can skip it.
- **Notifications:** a change to an `all` item inside a booked person's call window notifies that person, through the existing call-change channel when their call time changes.
