# Proposal: booking protection (database part)

**Status:** product design **approved by the owner** (#12 comment 7720697234, 2026-12-15). The database design here is for independent security and concurrency review; **nothing is applied**. The draft SQL is in [`booking-protection.draft.sql`](booking-protection.draft.sql), outside `supabase/migrations`. **Cancellation fee percentages are not approved.** They need separate approval and legal review, and no values are proposed or seeded here.

## What already exists (audit, 2026-12-15)
| Need | Today |
|---|---|
| Conflict detection | `staffing_matches` flags same-**date** bookings, only to the labor company, in crew suggestions. Not enforced at `send_offer` or `respond_offer`. |
| Replacement | An `unavailable` offer reopens the position, and the next offer links back to it (`replaces`). |
| Availability | `profile_availability` (per date). |
| Offer vs booking | `sent` / `confirmed` / `declined` / `unavailable`. No expiry, no availability-check stage. |

**Built without database changes in this PR (disabled, `booking_protection`):** freelancer-side clash warnings, computed in absolute time in each show's time zone (DST-safe). These are warnings only.

## Approved requirements and design

### 1. Offer expiry: company-configurable, with suggested defaults
| Urgency (decided at send) | Suggested default | When it applies |
|---|---|---|
| Emergency replacement | **30 min** | A replacement offer (`replaces` set) whose call starts within 24 h |
| Urgent | **4 h** | Call starts within 48 h |
| Upcoming | **24 h** | Call starts within 7 days |
| Standard | **48 h** | Everything else |

- **Storage:** `offer_expiry_settings` per labor company overrides each value, within platform bounds (at least 15 min, at most 7 days). Platform defaults sit in one row of `platform_offer_expiry` (admin-managed).
- **At send:** `send_offer` computes `offers.expires_at = least(now() + window, call_start)`, so an offer never stays open past the call. It stores `offers.urgency` so the freelancer and the company see why the window is short.
- **At answer:** `respond_offer` refuses an expired offer ("This offer expired; ask the company to resend").
- **Expired offers:** become `expired` lazily on read and through a periodic sweep (an existing scheduled job pattern, or `pg_cron` if approved), and the position reopens. Expiry never deletes anything.

### 2. Confirmed-booking conflicts: hard block, resolved by the company
- `respond_offer(accept)` **refuses** any time overlap with the freelancer's other **confirmed** bookings. **There is no freelancer override.** The offer stays `sent`, and the refusal names the conflicting booking's date and time (not its client).
- **Authorized resolution** happens on the company side, by a labor coordinator of the sending company (`is_labor_coordinator`), using existing tools:
  - (a) change this offer's call so it no longer overlaps (`change_call` / resend);
  - (b) withdraw this offer and book someone else (standby list below);
  - (c) the other booking is released by **its** company (cancellation, item 4).
- The freelancer can't resolve it alone. Each resolution step is logged (`log_activity`: `conflict_blocked`, `conflict_resolved`).
- **Sending:** `send_offer` refuses to send to someone already confirmed in an overlapping call. The coordinator sees the conflict before sending. Crew suggestions switch from the date-level check to the same time-level rule.

### 3. Server enforcement details (owner requirement)
- **Simultaneous acceptance:** `respond_offer` takes `pg_advisory_xact_lock(hashtextextended(freelancer_id::text, 0))` **before** checking overlaps. Two accepts by the same person (two tabs, two devices) are therefore serialized, and the second sees the first booking and is refused. The existing row lock on the position still prevents over-filling.
  - Lock order: freelancer lock, then the offer row, then the position row. That order is the same everywhere, so there are no deadlocks.
  - `send_offer` and `change_call` take the same freelancer lock before their overlap checks.
- **Event time zones:** new `events.time_zone` (IANA name, default `America/Chicago`, validated against `pg_timezone_names`). Calls are local wall-clock times at the venue.
- **Overlap rule:** `call_span(date, call, hours, tz)` returns a `tstzrange` in **absolute time**: `start = (date + call) at time zone tz`, `end = start + hours` (elapsed). Overlap means the ranges overlap (`&&`, half-open `[ )`), so back-to-back calls don't conflict.
- **DST and local-time safety (defined):**
  - **Spring-forward gap:** a local time that doesn't exist (for example 02:30 on the spring-forward date). **Refused at entry.** `create/update_position_request`, `change_call` and `send_offer` raise "02:30 doesn't exist on that date in <zone>; choose 03:00 or later". Nothing is silently shifted.
  - **Fall-back ambiguity:** a time that occurs twice (01:00–01:59 on the fall-back date). Accepted, stored as wall time, and shown with both offsets ("01:30 CDT or CST, ambiguous"). Production can pin it with `call_fold` (`first` / `second`) on the position. **For conflict checks an unpinned ambiguous call is conservative:** it occupies from its first possible start to its last possible end, so a real overlap is never missed. Expiry deadlines use the earliest possible start.
  - **Duration:** elapsed time, so a call across a DST change keeps its hours.
- **Overnight calls:** handled naturally, since the end is start plus elapsed hours.
- **Unknown times (defined):** a call with no time occupies the whole local day `[date 00:00, date+1 00:00)` in the venue's zone (23 or 25 h on DST days). Conservative: it conflicts with any confirmed call that day, and expiry treats the call as starting at local midnight. Once a time is set, the normal rules apply.
- **Cross-time-zone shows:** compared in absolute time.
- **Server-side only:** expiry, conflict blocking, gap refusal and ambiguity handling are enforced in the RPCs, inside the locks. The app's warnings (#60 code) use the same rules, but they are advice only; the database is the authority.
- **Tests (isolated stack):** `tests/e2e/booking-protection.e2e.mjs` in #49, run once the migration exists in the isolated stack. Covers:
  - two accepts racing (exactly one wins);
  - accept racing expiry, and accept racing cancellation;
  - spring-forward and fall-back calls; overnight; unknown time;
  - shows in two time zones.

### 4. Cancellation policies: platform defaults, company customization, accepted terms preserved
- **`cancellation_policies`** (platform default plus per-company versions): `id`, `owner` (`platform` or `labor_org`), `version`, `name`, `tiers jsonb`, `effective_at`, `created_by`.
  - **Tiers describe structure only:** `[{ "notice_hours": <n>, "pay": "pending-approval" }]`. Fee percentages stay **unset** until separately approved and legally reviewed; the app shows "Cancellation pay terms pending" until then.
  - Versions are immutable. A change creates a new version.
- **Company customization:** a company selects the platform default or its own version. Its versions must cover at least the platform's notice tiers (no weaker protection than the default), and validation happens in the save RPC.
- **Disclosed and accepted terms are preserved:**
  - `send_offer` copies the policy version in force onto the offer (`offers.cancellation_terms jsonb`: policy id, version, tiers, wording).
  - The freelancer sees these exact terms before accepting.
  - `respond_offer(accept)` records `offers.terms_accepted_at`.
  - Later policy changes never alter an accepted booking: amounts are always computed from the offer's own snapshot.
- **`cancel_booking(p_offer, p_reason)`:** company side (sending coordinator) or freelancer side, each with its own reason codes. It records who, when and why, and the notice given (in hours, absolute time). It computes the protected amount from the snapshot **only once fee values are approved**; until then it records the notice and tier only. Billing (`billable_hours`) gains a line when an amount exists. **Payments stay off.**

### 5. Availability checks and standby crew (from the original proposal; unchanged)
- `offers.kind = 'availability_check'`: "are you free?", not a booking. It never fills a position, and answers are `available` / `not_available`.
- `staffing_standby`: ranked backups per position, visible to the company and to each backup about themselves only. When a booking becomes unavailable or is cancelled, the next backup gets an emergency-replacement offer (30-min default expiry) prepared for the coordinator to send.

## Permissions
- Same audiences as offers today. Settings and policies can be written only by labor-company coordinators and admins (`is_labor_coordinator` / org admin), through RPCs. Platform defaults are admin-only (`admin_require`).
- No table write grants: everything goes through `security definer` RPCs with an audit trail.

## Verification before approval
- Isolated rebuild (#49): RLS tests per role, plus every concurrency and time test listed in 3.
- Schema-parity fingerprint updated after approval.
- Legal review of cancellation wording and fee values (separate approval).

## Time functions: verified in a throwaway local Postgres 16 (2026-12-15)
`local_instants`, `assert_local_time` and `call_span` from the draft were run in a local throwaway database, not the project's (America/Chicago, results in UTC):
- normal 08:00 → one instant;
- spring-forward 02:30 → none, and `assert_local_time` raises;
- fall-back 01:30 → two instants (06:30Z and 07:30Z); unpinned span 06:30–08:30Z; `first` and `second` pin each one;
- unknown time → 23 h on the spring date and 25 h on the fall date;
- overnight 20:00 + 8 h overlaps 02:00 next day, and back-to-back doesn't;
- 09:00 New York + 4 h doesn't overlap 12:30 Chicago;
- fall-back 00:00 + 3 h doesn't overlap 02:30; an unpinned 01:30 overlaps 02:15.

These match `tests/e2e/booking-protection.e2e.mjs`. Plain `timestamp at time zone` would have shifted 02:30 silently and chosen one 01:30. The draft no longer relies on that.

## Enforcement for engineering review (draft: [`booking-enforcement.draft.sql`](booking-enforcement.draft.sql))
### Overlapping confirmed bookings: two independent layers
1. **Serialization:** `respond_offer` takes a per-person advisory lock, then the offer row, then the position row. That order is fixed everywhere these locks are taken. Two accepts by the same person, from two devices or tabs, run one after the other.
2. **Hard guarantee:** `booking_spans` holds one row per confirmed booking with its absolute span. It has an exclusion constraint `(freelancer_id with =, span with &&)` (needs `btree_gist`).
   - A single trigger on `offers` keeps it in step: confirmed means span written; anything else means span removed. So no RPC can forget it.
   - Position edits and event time-zone changes re-sync the affected spans.
   - Even a future code path that skips the lock **cannot** create an overlap.

**Verified in a throwaway local Postgres 16, never the project database, with real concurrent sessions:**
- 3 rounds of two overlapping accepts (09:00 Chicago + 8 h vs 13:00 New York + 4 h): the first commits, the second waits and is refused. Exactly 1 confirmed each round.
- With the lock **bypassed** (racing direct status updates), the constraint alone refused the second.
- Back-to-back calls (16:00 after 08:00 + 8 h) are allowed.
- Refused:
  - accepting an expired offer;
  - accepting someone else's offer;
  - a call change (`confirmed_hours`) that overlaps another booking;
  - moving an unknown-time booking's position onto another booking;
  - an event time-zone change that creates an overlap.
- A cancelled booking frees its span.

**Messages and logging:** a refused accept rolls back completely, so no log line survives it (the earlier draft claimed one would). The company sees conflicts where it sends offers: `send_offer` refuses overlapping sends.

### Expired offers
- **Correctness never depends on cleanup.** `offer_expired(o)` (unanswered and past `expires_at`) is the single rule. `respond_offer` refuses expired offers, and reads treat them as expired before any sweep runs.
- **Cleanup:** `expire_offers(limit)` makes expiry durable. It runs in batches with `for update skip locked`, so it's safe to run concurrently and never blocks an accept. It's idempotent (verified: 1, then 0). It isn't callable by users.

| Cleanup option | Reliability | Cost | Needs | Recommendation |
|---|---|---|---|---|
| **`pg_cron` every 5 min** in the database | Runs inside Postgres; no network hop; survives app outages | None (Supabase extension) | Approval to enable the extension | **Recommended** |
| Vercel Cron calling a protected route | Depends on deploys and the route; Hobby plan limits frequency | Possibly plan limits | Route, secret, Vercel change | No |
| GitHub Actions schedule | Best-effort timing; can be delayed or disabled | Actions minutes | Workflow activation (blocked) | No |
| Lazy only (no sweep) | Correct, but statuses only change when read | None | Nothing | Acceptable interim |

### Cancellation fees
Still disabled. Nothing here computes or charges a fee, and fee values are not seeded, pending legal review.

### Existing data (read-only pilot lookup, 2026-12-15)
- 5 offers, all confirmed; 0 people with two confirmed calls on the same day. The backfill would create 5 spans with no conflicts.
- If a conflict is ever found, the backfill stops for a person to resolve it. Nothing is silently dropped.


## Approved decisions (owner, #12 7722109781, 2026-12-15) and what changed
- **Venue time zones (decision 3):** migration 1 is now its own draft, [`time-foundation.draft.sql`](time-foundation.draft.sql).
  - No default; the reviewed per-event mapping is in [time-zone-mapping.md](time-zone-mapping.md).
  - The Denver show would have been 1 h off under a Chicago default.
  - The preflight stops on any unmapped event (verified atomic).
- **TBD call times (decision 2):** `staffing_requests.call_time` becomes nullable.
  - A TBD booking blocks the whole local day (conservative).
  - Accepting one needs **explicit agreement**: `respond_offer(..., p_tbd_agree)` stores `offers.tbd_agreed_at`.
  - When the time is later set, the booking goes to `change_pending`, and the technician confirms through the existing call-change flow.
- **Extensions (decision 4):** approved as architecture only, not installed. Compatibility and cost, checked read-only on the pilot:

  | Extension | Pilot status | Needed for | Cost |
  |---|---|---|---|
  | `pg_cron` | **Already installed (1.6.4)**, running 3 jobs: admin jobs every 15 min, email worker every minute, reminders hourly | The 5-minute `expire_offers` job: a 4th job in the same pattern | No new extension, no added plan cost; runs on existing database compute |
  | `btree_gist` | Available (1.7), **not installed** (Postgres 17.12) | The `booking_spans` exclusion constraint | Free; installing it needs a separate approval |

  Supabase advises at most 8 concurrent cron jobs, each under 10 minutes. `expire_offers` is a single indexed update in batches of up to 500, far below that.
- **Expiry enforcement stays independent of cleanup:** `respond_offer` refuses expired offers, and reads treat them as expired, whether or not the job ran.
- **Cancellation fees:** still pending legal review. Nothing is seeded or charged.
