# Proposal 2: Room-specific floor plans

**Status:** proposal only. It needs database and storage-policy changes, so it needs separate approval. It depends on Proposal 1's `event_rooms`; if Proposal 1 isn't approved, rooms would be created here instead.

## Problem
Floor plans are generic uploads in `event_files`. Crew can't open "the plan for my room" from Day-of. There is no version history ("which plan is current?") and nothing marks where key positions are.

## Goals
1. Each room has floor plans, with a clear current version and older ones kept.
2. PDF and image plans open on a phone at the venue with pinch-zoom.
3. Optional simple **pins** on an image plan: FOH, video village, LED processor, power drop, dock. No drawing tools or CAD.
4. Crew on the show see their room's current plan from Day-of and the Show sheet.

**Not in scope:** CAD editing, scale measurement, and 3D.

## Data model
```sql
create table public.room_plans (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  room_id uuid not null references public.event_rooms on delete cascade,
  version int not null,
  title text not null check (length(title) between 1 and 120),          -- "Ballroom B, rev C"
  storage_path text not null unique,                                     -- private bucket, like event-files
  mime text not null check (mime in ('application/pdf','image/png','image/jpeg','image/webp')),
  bytes int not null check (bytes <= 26214400),                          -- 25 MB
  is_current boolean not null default true,
  uploaded_by uuid references auth.users, created_at timestamptz not null default now(),
  unique (room_id, version)
);
create unique index room_plans_one_current on public.room_plans (room_id) where is_current;
create table public.room_plan_pins (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.room_plans on delete cascade,
  x numeric(5,4) not null check (x between 0 and 1), y numeric(5,4) not null check (y between 0 and 1),   -- relative position
  label text not null check (length(label) between 1 and 60), kind text not null default 'note'
);
```
- **Storage:** reuse the existing **private** `event-files` bucket under the `plans/<event>/<room>/` prefix. Files are served by short-lived signed URLs (120 s), exactly as Files are today. No public bucket.
- **Upload policy:** the same rule as `files_insert`, limited to production staff who aren't in-house technicians.

## Permissions
- **Read:** `can_view_event(event_id)`, the same as event files.
- **Write:** production staff of the show (not in-house technicians).
- Publishing a new version flips `is_current` in one transaction through a `security definer` function, `publish_room_plan(plan_id)`, which writes an `activity` row.

## App changes
- **Show page → Rooms:** each room has a Floor plans card (current plan, version list, upload new version).
- **Plan viewer:** full-screen with zoom; pins as numbered markers with a legend list (accessible, not color-only); PDFs open in the browser viewer.
- **Day-of and Show sheet:** a "Room plan" link per crew card.
- When a new version is published, crew assigned to that room get a notification ("Floor plan updated for Ballroom B").

## Rollout, rollback and tests
- **Rollout:** behind Feature Management (`floor_plans`), off by default.
- **Rollback:** switch it off. Files remain private and nothing else references them.
- **Tests:**
  - RLS and storage-policy tests per role;
  - signed URLs expire;
  - mime and size limits;
  - render tests for the viewer, with pins listed in text.

## Cost
Uses existing Supabase storage. Plans are typically 1 to 10 MB per room per show; pilot usage stays within the current plan, with no new service.

## Open questions
1. Should planners see plans (often they supply them)? If so, should planners also be able to upload?
2. Are pins needed for the pilot, or are versioned files enough?

## Effort
About 3 to 4 days on top of Proposal 1's rooms.
