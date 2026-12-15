# Consolidated database architecture review package

## Current state (2026-12-15): this section supersedes the earlier status, scope, rollback and decisions sections below
**Authoritative SQL:** executable, one transaction each, with a built-in preflight. Nothing has been applied to the pilot or production.

| Order | Migration | File | Approvals | Recovery |
|---|---|---|---|---|
| 0 | Client financial privacy | #62 `financial-privacy.migration-draft.sql` | Decision 1 (7722109781) | Forward-fix only |
| 0b | Crew pay and private roster notes | #62 `crew-compensation-privacy.migration-draft.sql` | Items 1–2 (7723731707) | Forward-fix only |
| 1 | Time foundation and TBD calls | `migration-drafts/1-time-foundation.sql` + `.pilot-mapping.sql` | Decisions 2–3; Cedar Point = `America/Denver` (7723731707, item 3) | Drop the new columns and functions; call times can't become NOT NULL again once TBD rows exist |
| 2 | Booking protection | `migration-drafts/2-booking.sql` | Decision 4; `btree_gist` approved for **isolated testing only**; production install needs separate authorization | Map `expired`/`cancelled` back to `declined` |
| 3 | Financial integrity | `migration-drafts/3-finance.sql` | Decision 7 order; fees pending legal | Void credit notes first |
| 4 | Gear drafting and readiness | `migration-drafts/4-gear-readiness.sql` | Decision 7 order | Low |
| 5 | Rooms and run of show | `migration-drafts/5-rooms.sql` | Decision 5 | Low (text `room` untouched) |
| 6 | Confidential events and profiles | `migration-drafts/6-confidential-profiles.sql` | Decision 6 | Forward-fix only (security) |

**Superseded:** the earlier drafts listed below (`booking-protection.draft.sql`, `rooms-run-of-show.draft.sql`, `finance-integrity.draft.sql`, `gear-drafting-fix.draft.sql`, `confidential-events.draft.sql`, `db-review-additions.draft.sql`) are history. The table above is what would ship.

**Verification (local full schema, Postgres 16, every repo migration applied; see `migration-drafts/compatibility.md`):**
- 0 + 0b + 1–6 apply in order.
- Each stage's tests are identical across rebuilds, including the concurrent cases (overlapping accepts, simultaneous invoice sends).
- Every one of the app's 431 database calls resolves on both the old and the new schema.
- Each preflight stops the transaction, with nothing created, on a re-run or on drift.

**Release order:**
- 0 and 0b: the app first, then the database, in the same window.
- 1–6: the database first, then any app that uses the new parameters.
- Each approved stage becomes one migration file after #55 merges.

**Open decisions:**
- Cancellation fee values (pending legal review).
- Production `btree_gist` installation.
- Production `pg_cron` expiry job.
- Admin screens for granting finance and payroll access (to be built disabled).

---

**Status:** for independent database security and concurrency review, then owner approval. **Nothing in this package is applied.** No migration files, no production or pilot changes. All dependent app features ship disabled.

**Scope:** four proposals, plus the additions this cycle needed.

| # | Proposal | Where it lives | Draft SQL | App side (disabled) |
|---|---|---|---|---|
| 1 | Booking protection | #60 `docs/plans/booking-protection-proposal.md` | `booking-protection.draft.sql` (#60) | #60 `booking_protection` |
| 2 | Structured rooms and run of show | #56 `docs/plans/rooms-run-of-show-proposal.md` | `rooms-run-of-show.draft.sql` (#56) | #56 `room_details` |
| 3 | Change-order reconciliation | #61 `docs/plans/change-orders-proposal.md` | none yet (no new tables; column and RPC changes listed below) | #61 `change_reconciliation`, `gear_reconciliation` |
| 4 | Professional profile privacy and confidential events | #46 `docs/plans/profiles-proposal.md` | [`db-review-additions.draft.sql`](db-review-additions.draft.sql) A4; [`confidential-events.draft.sql`](confidential-events.draft.sql) | none yet |
| + | Planner readiness, gear drafting fixes, financial integrity | this package | A1; [`gear-drafting-fix.draft.sql`](gear-drafting-fix.draft.sql); [`finance-integrity.draft.sql`](finance-integrity.draft.sql) | #50 `planner_readiness`; #61 `gear_reconciliation` |

## 1. Combined change inventory

**New tables (11):**
- `platform_offer_expiry`, `offer_expiry_settings`, `cancellation_policies`, `labor_cancellation_choice`, `staffing_standby` (1);
- `rooms`, `ros_items`, `ros_cues` (2);
- `profile_verified_work`, `profile_references`, `profile_share_links` (4).

**Columns on existing tables.** Several proposals touch the same tables, so they need one agreed order.

| Table | Column | From | Notes |
|---|---|---|---|
| `events` | `time_zone text` (IANA, default `America/Chicago`) | 1 | Validated by trigger against `pg_timezone_names` (CHECK can't subquery). Run-of-show times in 2 should use it too. |
| `events` | `confidential boolean default false` | 4 | Read only by `pro_profile`. |
| `staffing_requests` | `call_fold text` (`first`/`second`) | 1 | **Added this cycle:** the E2E tests use it, and it was missing from the draft. |
| `staffing_requests` | `room_id` | 2 | Text `room` kept and backfilled. |
| `offers` | `kind`, `urgency`, `expires_at`, `cancellation_terms`, `terms_accepted_at`, cancel columns; status values `expired`, `cancelled`, `available`, `not_available` | 1 | The status CHECK is replaced, not widened in place. |
| `gear_sections` | `room_id` | 2 | |
| `event_files` | `room_id`, `kind` | 2 | |
| `change_requests` | `room_id` | 2 | |
| `change_revisions.lines[]` | `category` (jsonb key, validated in `propose_change`) | 3 | Old lines read as `other`. No column. |
| `call_changes` | `change_id` | 3 | |
| `memberships` | `can_approve_changes`, `approval_limit` | 3 | Defaults keep today's behaviour. |

**New or changed functions:**
- **1:**
  - new: `local_instants`, `assert_local_time`, `call_span`;
  - changed: `send_offer`, `respond_offer`, `change_call`, `create/update_position_request`;
  - new: `cancel_booking`, expiry sweep.
- **2:** six `room_*` / `ros_*` save and delete RPCs, each with `p_version`.
- **3:**
  - changed: `propose_change` (categories) and `respond_change` (approver limit);
  - new: an RPC for admins to manage approvers.
- **4:**
  - `pro_profile` gains `p_token` and the disclosure rules;
  - new opt-in, reference-consent and share-link RPCs.
- **+:**
  - new: `event_readiness`, `gear_short_exists` (internal), `flag_changed_quote_sections` (internal);
  - changed: one line in `draft_gear_sections` and one call in `trg_quote_gear`.

**Scheduled work:** the offer-expiry sweep (1). Choose an existing scheduled-job pattern or `pg_cron`. Owner decision; expiry is enforced lazily on read even without the sweep.

## 2. Recommended migration order
Per-migration details (tables, functions, triggers, RLS, existing data, rollback, permission tests) are in **[db-migration-review.md](db-migration-review.md)**.
1. **Time foundation.**
2. **Booking protection and enforcement:** exclusion-constraint spans, serialized accepts, server-side expiry, the `expire_offers` sweep (`booking-enforcement.draft.sql`, #60).
3. **Change orders and financial integrity** (`finance-integrity.draft.sql`).
4. **Gear drafting fixes and planner readiness** (`gear-drafting-fix.draft.sql`, A1).
5. **Rooms and run of show.**
6. **Confidential events and profiles** (`confidential-events.draft.sql`, A4).

## 3. Shared security model (all four proposals)
- **Writes only through RPCs:**
  - `security definer`, `set search_path = ''`, execute revoked from `public` and `anon`;
  - no table write grants for `anon` or `authenticated`;
  - internal helpers are revoked from `authenticated` too.
- **Reads through RLS** with today's audiences. No proposal widens who can see existing data.
- **Concurrency:**

  | Area | Mechanism |
  |---|---|
  | Accepting offers | Per-person advisory lock, then row locks (1) |
  | Editing rooms and run of show | Optimistic `version` on every write (2) |
  | Approving changes | Existing row lock, plus the approval limit read inside the lock (3) |
  | Share-link use | Single-row update; tokens are 32 random bytes, stored only as a sha256 hash (4) |

- **Audit:** `log_activity` on every write, including blocked conflicts (`conflict_blocked`).
- **Time:** every comparison is in absolute time.
  - Times skipped by the spring clock change are refused at entry.
  - Ambiguous fall-back times are conservative unless pinned.
  - Unknown call times occupy the whole local day.

## 4. Privacy matrix (consolidated)

| Viewer | Client revenue | Production costs (rentals, labor invoices) | Technician pay | Run of show and cues | Profile data of others |
|---|---|---|---|---|---|
| Planner | Own shows | No | No | `all` items, no cues | Public or share-link scope only |
| Production admin or labor coordinator | Yes | Yes | No (in-house crew: labor coordinators only) | All | Same |
| Production member (other) | Yes | No | No | All | Same |
| Labor company | No | Its own labor invoices | Its own crew (admins see the comparison) | `all` items in its rooms | Same |
| Technician | No | No | Own only | `all` items in their rooms; own department's cues | Own full profile |
| Anyone else | No | No | No | No | Public profile only |

`pro_profile` never reads rates, pay, hours billed, invoices, notes, crew lists or other crew. Confidential events show only the position, the year and "Confidential client".

## 5. Verification done (no project database touched)
- **Throwaway local Postgres 16:**
  - `call_span` and the time helpers: 16 cases, all as specified (#60 proposal, "Time functions: verified");
  - the appendix applied cleanly to stub tables;
  - `event_readiness` gives none → preparing → ready → loaded, returns nothing to roles without access, and a flagged section blocks "ready";
  - `flag_changed_quote_sections` flags changed quantities and removed lines, leaves unchanged lines alone, and is idempotent;
  - as `authenticated`, calls to the internal helpers and direct writes to profile tables are refused.
- **Isolated DB tests written:** `tests/e2e/booking-protection.e2e.mjs` (#49, 11 tests, skipped until schema 1 and 2 exist).
- **Unit tests:** the app side of every proposal (#50, #53, #56, #60, #61).

## 6. Verification required before approval
- **#49 isolated rebuild** of each migration in order:
  - RLS tests for every row of the privacy matrix;
  - concurrency tests (two accepts; two version saves; two approvers);
  - the booking E2E suite;
  - schema-parity fingerprint update;
  - Supabase advisors on the isolated stack.
- **Tests still to write, once each migration is approved for the isolated stack:**
  - rooms and run of show RLS (per role);
  - room delete with links;
  - change approver limits (including a limit changed mid-approval);
  - `call_changes.change_id` flow;
  - profile tests: confidential-event leak, no amount fields in output keys, revoked and expired tokens give the same response as bad tokens;
  - planner readiness with no item data in the output.
- **Independent review points:**
  1. `respond_offer` lock order (advisory, then offer, then position) against existing callers, to rule out deadlocks.
  2. The `offers.status` CHECK replacement and every existing reader of status.
  3. The room backfill on real data (#56's duplicate detection first).
  4. `gear_short_exists`: refactor the availability body out of `gear_availability` so both share one rule (the draft returns `false` until then).
  5. The expiry sweep mechanism.
  6. The `pro_profile` output key allowlist.

## 7. Rollback
Every draft includes one.
- New tables and columns are dropped.
- Changed functions are restored from their current migration.
- Backfilled `room_id` can be discarded, because text `room` is untouched.
- No data is deleted by any forward step.

## 8. Owner decisions needed
1. **Cancellation fee values:** pending legal review and separate approval. None are seeded.
2. Expiry sweep: an existing job pattern or `pg_cron` (cost and approval).
3. Rooms (#56 questions):
   - Can planners propose run-of-show changes, or only read them?
   - Do freelancers see the whole run of show or only their call window?
   - Do labor companies get cues?
4. Planner readiness:
   - Is "Gear being prepared · x of y sections ready" acceptable to show planners?
   - Should rentals be included (counts only)?
5. Confidential events: may the planner set the flag, or only production?
6. The approval order of the six migrations (section 2).
