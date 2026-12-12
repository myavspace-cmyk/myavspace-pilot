# Proposal 2: Room-specific floor plans (revision 3)

**Product:** approved by the founder. **Technical:** this revision is submitted for safeguard review.

Nothing is implemented and no migration is applied. It ships disabled (flag `floor_plans`, `status = 'off'`). It depends on Proposal 1's `event_rooms`. Common rules: [00-common-safeguards.md](00-common-safeguards.md).

## Architecture
- **A new private bucket, `room-plans`**, rather than a path inside `event-files`:
  - the existing `event-files` write policy lets any planner, production or labor member of the event write anywhere under `<event>/…`, which is broader than this feature allows;
  - a separate bucket keeps file policies isolated and lets the bucket enforce type and size.
- **Upload is reserve, then upload, then verify, then publish:**
  1. **Reserve:** `room_plan_reserve(event, room, title, mime, bytes)` checks the editor, then inserts a `pending` row with a server-chosen path `<event>/<room>/<plan_id>.<ext>`. The client never picks the path.
  2. **Upload:** the browser uploads directly to that exact path through the bucket policy below. Uploads go to Storage, not through the app server's 4 MB body limit.
  3. **Verify:** the server action reads the first 16 bytes and the stored size and checks the magic numbers against the declared type:
     - PDF `%PDF-`;
     - PNG `89 50 4E 47`;
     - JPEG `FF D8 FF`;
     - WebP `RIFF….WEBP`.

     On a mismatch the object is deleted and the row is marked `rejected`. PDFs are never rendered on the server.
  4. **Publish:** `room_plan_publish(plan_id)` locks the room's plans, makes this one current, and writes an audit row and notification.

## Database design (migration `2026121xxxxxxx_floor_plans.sql`, not applied)
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-plans', 'room-plans', false, 26214400, array['application/pdf','image/png','image/jpeg','image/webp']);

create table public.room_plans (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null, room_id uuid not null,
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete cascade,  -- same event/room integrity as ROS
  version int,                                               -- assigned at publish
  title text not null check (length(btrim(title)) between 1 and 120),
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg|webp)$'),
  mime text not null check (mime in ('application/pdf','image/png','image/jpeg','image/webp')),
  bytes int not null check (bytes between 1 and 26214400),
  status text not null default 'pending' check (status in ('pending','verified','published','superseded','rejected','deleted')),
  is_current boolean not null default false,
  uploaded_by uuid not null references auth.users, created_at timestamptz not null default now(),
  verified_at timestamptz, published_at timestamptz, published_by uuid references auth.users,
  check (storage_path like event_id::text || '/' || room_id::text || '/' || id::text || '.%'),   -- path is bound to its row
  unique (room_id, version)
);
create unique index room_plans_one_current on public.room_plans (room_id) where is_current;
create table public.room_plan_pins (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.room_plans on delete cascade,
  x numeric(5,4) not null check (x between 0 and 1), y numeric(5,4) not null check (y between 0 and 1),
  label text not null check (length(btrim(label)) between 1 and 60),
  kind text not null default 'note' check (kind in ('foh','video','power','dock','rigging','stage','note'))
);
insert into public.feature_flags (key, name, description, routes, status) values ('floor_plans','Floor plans','Room-specific floor plans','{}','off');
```
- RLS is on for both tables. Clients can't insert, update or delete directly; changes go through RPCs only. Reads go through policies that call `public.plan_can_read(event, room)`.

## Storage policies (bucket `room-plans`)
- **insert:** `bucket_id = 'room-plans' and public.plan_upload_ok(name)`. True only when:
  - a `room_plans` row exists with `storage_path = name`, `status = 'pending'` and `uploaded_by = auth.uid()`;
  - the row was created in the last 30 minutes;
  - `plan_can_edit(event)` holds;
  - the flag is on.

  This binds path ownership to the reservation.
- **select** (used to create signed URLs): `public.plan_object_read(name)`. True only for a row with status `published` or `superseded` that `plan_can_read` allows, or for the uploader's own `pending` or `verified` row. Signed URLs come from the **server action** after this check and expire in **120 seconds**.
- **update:** none. Objects are immutable; a new version is a new object.
- **delete:** only `public.plan_object_delete_ok(name)`, true for the uploader's own `pending` or `rejected` object. Cleanup uses the service routine below.

## Permission matrix
| Who | View published plans | Upload or publish | Pins | Delete a version |
|---|---|---|---|---|
| Production admin | yes | yes | yes | yes (not the current one) |
| Production staff (not in-house tech) | yes | yes | yes | own pending or rejected only |
| In-house technician | rooms they're booked in | no | no | no |
| Labor coordinator (routed) | rooms with their requests | no | no | no |
| Confirmed crew | their rooms | no | no | no |
| Planner | only with `ros_access` (shared with Proposal 1); upload with `editor` | with `editor` | no | no |
| Anyone else, or flag off | no | no | no | no |

## Transactional publication with locking
`room_plan_publish(plan)`:
1. Checks the caller and the flag.
2. `select … from room_plans where room_id = … for update` locks all of the room's plans.
3. Requires `status = 'verified'`.
4. Sets the previous current plan to `is_current = false, status = 'superseded'`.
5. Sets `version = coalesce(max(version), 0) + 1`, `is_current = true`, `status = 'published'`.
6. Writes the audit row and notifies crew in the room (deduplicated per user, room and day, as in Proposal 1).

Concurrent publishes are serialized by the lock, and the partial unique index guarantees one current plan.

## Orphan cleanup and retention
- A scheduled job uses the existing pg_cron (every 15 minutes) and calls an **Edge Function**, `plans-cleanup`, through `pg_net`, the same pattern as `send-email`. It deletes objects through the Storage API, because deleting rows from `storage.objects` would leave files behind. It removes:
  - `pending` rows over 2 hours old, and their objects if any;
  - `rejected` rows over 24 hours old;
  - storage objects in `room-plans` with no row (a list-and-compare, capped at 500 objects a run).
- **Retention:** superseded versions are kept for 1 year after the event ends, then deleted by the same job. The current version is kept while the event exists. Deleting an event cascades the rows, and the job removes the files.
- The Edge Function uses the service role key **inside the function only**. It is invoked with a shared secret stored in Vault, the same as `send-email`. No new secret type is introduced.

## Testing (in addition to the common strategy)
- **Storage, with negatives:**
  - upload to an unreserved path;
  - upload to another user's reserved path;
  - a path for another event or room;
  - a type not in the allowed list;
  - an oversize file;
  - a reservation older than 30 minutes;
  - deleting someone else's object;
  - reading a pending plan of another user;
  - signed URL creation for a non-member;
  - everything with the flag off.
- **Magic bytes:** a PNG renamed `.pdf`, an HTML file sent as `image/png`, and a PDF claiming to be JPEG are all rejected and the object deleted.
- **Publish:** two concurrent publishes lead to one current plan with sequential versions; publishing an unverified plan fails; the audit and notification roll back on error.
- **Cleanup:** stale pending rows, orphan objects and retention cut-offs, run in the dry-run stack.
- **Render:** viewer zoom, pins listed as text with an accessible legend, and Day-of and Show sheet links for each role.

## Rollback
1. Flag `off`.
2. Revert the code.
3. Run the rollback, which:
   - unschedules the job;
   - drops the RPCs, policies and tables;
   - empties and deletes the `room-plans` bucket **through the Storage API** with `scripts/empty_room_plans.ts`, run by an admin.

Export plans first if they need to be kept.

## Resource usage
- **Storage:** about 1.5 GB a year at most at pilot scale (see 00).
- **Edge Function:** about 100 calls a day, free tier.
- **Egress:** under 5 GB a month.
- **Engineering:** about 4 to 5 days after Proposal 1.

## Revision 3 (answers to comment 7655140857; supersedes earlier sections where they differ)
- **Trusted verifier with immutable object identity:**
  - Verification is **not** a client-callable action. The Edge Function `plans-verify` (service role, inside the function only) is invoked by the app server with the reservation id.
  - It reads the object through the Storage API and records `object_id` (`storage.objects.id`), `object_etag` (or a SHA-256 of the bytes), `bytes` and the sniffed `mime` on the row, and sets `status = 'verified'`.
  - `room_plan_publish` then checks that the **current** `storage.objects` row for the path still has the same `id` and `etag`. A replaced object fails to publish.
  - There is no authenticated RPC that can set `verified`: the column update is revoked, and only the function's role can call `room_plan_mark_verified`.
- **Uploads can't be replaced:** after the first successful upload, the storage `update` policy denies everything and `insert` (`upsert`) on an existing name is denied.
- **Publication locks the parent room:**
  - `room_plan_publish` first locks `event_rooms` (`for update`), then the room's plans. Version allocation is `max(version) + 1` under that lock.
  - **CHECKs keep status and current consistent:** `is_current` implies `status = 'published'`; `status = 'published'` implies `version is not null`.
  - The partial unique index keeps one current plan per room.
- **Cleanup races:**
  - Cleanup deletes a pending row only with `status = 'pending' and created_at < now() - '2 hours'`, by a conditional `update … returning` that moves it to `deleted`, and only then removes the object.
  - A concurrent publish or verify holds the row lock, so cleanup skips it.
  - **Verified but never published** rows are kept for 7 days and then marked `deleted`, with their objects removed.
- **Signed URLs:**
  - Signed URLs stay valid for up to **120 seconds** after access is revoked or the flag is turned off. That is a documented residual risk.
  - The app never caches or reuses signed URLs, and each URL is created per view after the read check.
  - For an urgent revocation, the "emergency off" runbook also moves the bucket to `public = false` (already the case) and calls the Storage API to remove the object if needed.
- **The flag covers every storage path:** the `room-plans` select, insert and delete policies **all** include `public.feature_on('floor_plans')`, so with the flag off no signed URL can be created and no upload or delete succeeds. A test covers each path.
- **Retention:** **there is no automatic deletion of superseded versions.** The 1-year deletion is removed pending founder retention approval; superseded versions are kept indefinitely. Only failed artifacts are removed automatically: never-uploaded or rejected reservations, and verified-but-never-published rows after 7 days.
