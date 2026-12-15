# Database migration review: six proposed migrations

**Status:** for engineering review. **Nothing is applied.** No migration files exist; every draft lives in `docs/plans/*.draft.sql`, outside `supabase/migrations`. Companion to the [review package](db-architecture-review-package.md).

**How the drafts were checked:**
- in a throwaway local Postgres 16 against stub tables, including real concurrent sessions where it matters;
- against today's function bodies copied from the migrations;
- with read-only, counts-only lookups on the pilot for existing data.

The project database was never written.

## Approved for engineering review (owner, #12 7722109781, 2026-12-15)
All seven product and architecture decisions are approved. **This is not authorization to run anything:** no extension installation, migration, production change, spending or activation. Cancellation fees remain pending legal review.

**Review order:** 0 → 1 → 2 → 3 → 4 → 5 → 6.

| # | Migration | Draft | Preflight (read-only, before applying) | Isolated tests (#49) | Rollback |
|---|---|---|---|---|---|
| **0** | **Financial privacy correction** (separate security fix; app part in draft PR #62) | `financial-privacy.draft.sql` (#62) | Count in-house techs (`labor_roster.staff`); confirm the five policy names exist as expected; confirm no non-tech production member is on the roster without a coordinator role | `financial-privacy.e2e.mjs` (`FIN_FIX=1`); `cross-company.e2e.mjs` corrected matrix | Restore 5 policies and 6 RPCs; drop new objects (re-opens the gap, owner approval only) |
| 1 | Time foundation and TBD calls | `time-foundation.draft.sql` (#60) | Re-run the event lookup; every event in [time-zone-mapping.md](https://github.com/myavspace-cmyk/myavspace-pilot/blob/claude/booking-protection/docs/plans/time-zone-mapping.md), **Denver venue confirmed**; the built-in preflight stops if any event is unmapped (verified atomic) | `booking-protection.e2e.mjs` (time zone, TBD agreement) | Drop columns, triggers and functions; `call_time NOT NULL` only if no TBD rows |
| 2 | Booking protection and enforcement | `booking-protection.draft.sql`, `booking-enforcement.draft.sql` (#60) | **`btree_gist` installation needs its own approval** (available 1.7, not installed); 0 overlapping confirmed bookings (span query); `pg_cron` already installed (3 jobs, so this adds a 4th); list every `offers.status` reader | `booking-protection.e2e.mjs` (concurrency, expiry, overlaps, DST) | Map `expired`/`cancelled` → `declined`; drop spans and triggers; restore RPCs |
| 3 | Change orders and financial integrity | `finance-integrity.draft.sql`, `change-orders-proposal.md` (#61) | 0 shifts billed twice; 0 events over the cap; ≤ 1 live final per event; ≤ 1 booked rental offer per request; current `invoices.kind` values | `finance-integrity.e2e.mjs` (deposits, installments, change cap, credits, corrections, labor race, history) | Void any credit notes first; drop the new objects; restore 6 functions |
| 4 | Gear drafting fixes and planner readiness | `gear-drafting-fix.draft.sql`, `db-review-additions.draft.sql` A1 | Count negative-price lines on approved quotes and changes; confirm no approved quote was edited outside the app | `gear-drafting.e2e.mjs` (2 run now, 3 with `GEAR_FIX=1`) | Restore `draft_gear_sections`; drop the guard and the functions |
| 5 | Rooms and collaborative run of show | `rooms-run-of-show.draft.sql` (#56) | Normalized vs raw room names per show (duplicates); positions with a text room (0 on the pilot today) | `rooms-ros.e2e.mjs` (ownership, advance access, room/department cues, history) | Drop tables and `room_id` columns; text `room` untouched |
| 6 | Confidential events and professional profiles | `confidential-events.draft.sql`, A4 | Open gigs per event; email templates that include the event name; offline endpoints present (#59) | `confidential-events.e2e.mjs`; profile tests (to write with A4) | Drop the new objects; restore `open_gigs`, `pro_profile` and the templates |

**Resolved decisions (no longer open):**
- **TBD calls:** allowed, with explicit agreement and whole-day protection.
- **Venue time zones:** a verified mapping, no default.
- **Extensions:** approved as architecture only. `pg_cron` is already installed, so the cleanup is a 4th job. `btree_gist` still needs installation approval.
- **In-house tech financial access:** fixed (migration 0).
- **Rooms:** the approved collaborative permissions.
- **Confidential events:** per-company restrictions; offline copies off by default.
- **Review order:** as above.

## Executable drafts and full-schema verification (2026-12-15)
All seven stages are now **executable SQL**: real function definitions, policies, grants and revokes, generated from the current function bodies.
- **Migration 0:** #62.
- **Stages 1–6:** [`migration-drafts/`](migration-drafts/README.md).
- **Verification:** all seven were applied in order, each as one transaction, to a throwaway local Postgres holding the **complete application schema** (all 68 repo migrations, fingerprint-matched to the pilot), then tested through the real functions as each role. Results, dependencies, preflights, rollback risks and the stub-vs-full distinction are in that README. **Nothing was applied to the pilot or production.**

## Summary

| # | Migration | Drafts | Depends on | Pilot rows affected (2026-12-15) |
|---|---|---|---|---|
| 1 | Time foundation | `booking-protection.draft.sql` (#60, first part) | — | 7 events get `time_zone`; 19 positions gain `call_fold` (null) |
| 2 | Booking protection and enforcement | `booking-protection.draft.sql`, `booking-enforcement.draft.sql` (#60) | 1 | 5 offers (all confirmed) → 5 booking spans, 0 conflicts |
| 3 | Change orders and financial integrity | `change-orders-proposal.md` (#61), `finance-integrity.draft.sql` | — | 1 change; 2 labor invoices (1 sent, 1 void) → items backfilled; 2 client invoices; 2 rental offers; 2 worked hours; 5 pay rows |
| 4 | Gear drafting fixes and planner readiness | `gear-drafting-fix.draft.sql`, `db-review-additions.draft.sql` A1 | — | 9 gear sections, 5 approved quotes; no backfill |
| 5 | Rooms and run of show | `rooms-run-of-show.draft.sql` (#56) | 1 | 19 positions, **0 with a room** → nothing to backfill today |
| 6 | Confidential events and profiles | `confidential-events.draft.sql`, `db-review-additions.draft.sql` A4 | 3 (verified work reads approved hours) | 7 events (`confidential` false); 10 profiles (no rows until people opt in) |

## 1. Time foundation
- **Tables:** `events` + `time_zone text not null default 'America/Chicago'`; `staffing_requests` + `call_fold text null`.
- **Functions (new):** `local_instants`, `assert_local_time`, `call_span(date, time, numeric, text, text)`.
- **Triggers:** `events_time_zone_valid` (before insert/update; checks `pg_timezone_names`, since CHECK can't subquery).
- **RLS:** none new. New columns follow the existing table policies.
- **Existing data:** a per-event verified mapping, no default. 6 events are Central (5 in Chicago, 1 in Austin); **1 is Denver (Mountain)**, which a Chicago default would have put 1 h off. See [time-zone-mapping.md](https://github.com/myavspace-cmyk/myavspace-pilot/blob/claude/booking-protection/docs/plans/time-zone-mapping.md).
- **TBD calls (approved):** `call_time` becomes nullable. Accepting a TBD offer needs explicit agreement (`tbd_agreed_at`). The booking blocks the whole local day, and setting the time later needs the technician's confirmation.
- **Rollback:** drop the three functions, the trigger, and both columns. Nothing reads them until migration 2.

## 2. Booking protection and enforcement
- **Tables (new):**
  - `platform_offer_expiry`, `offer_expiry_settings`;
  - `cancellation_policies` (fee values **not seeded**), `labor_cancellation_choice`;
  - `staffing_standby`, `booking_spans`.
- **Columns:** `offers` + `kind`, `urgency`, `expires_at`, `cancellation_terms`, `terms_accepted_at`, cancel fields. The status CHECK is replaced to add `expired`, `cancelled`, `available`, `not_available`.
- **Extension:** `btree_gist` (free; enabling it needs approval).
- **Functions:**
  - changed: `respond_offer` (lock order: person, then offer, then position; expiry; conflict), `send_offer` (expiry, refuse overlapping sends), `change_call`, `create/update_position_request` (`assert_local_time`);
  - new: `offer_span`, `offer_expired`, `expire_offers`, `cancel_booking`.
- **Triggers (new):** `offer_span_sync` (offers), `request_span_sync` (staffing_requests), `event_tz_span_sync` (events).
- **Constraint:** `booking_spans_no_overlap` (an exclusion constraint per person).
- **RLS:** read policies on the new settings tables (company members; platform defaults readable by all). `booking_spans` has no policies and no grants: server-only.
- **Scheduler:** `expire_offers()` every 5 minutes via `pg_cron` (recommended; approval needed). Correctness doesn't depend on it.
- **Existing data:** 5 confirmed offers backfill to 5 spans. 0 same-day doubles, so 0 expected conflicts. If one appears, the migration stops for a person to resolve it.
- **Existing code affected:** every reader of `offers.status` must treat `expired` and `cancelled`.
  - App: the freelancer home, schedule, show page, approvals and progress tracker. The #60 code already handles them.
  - SQL: `event_role` (status `<> 'declined'` would treat expired offers as on the show; change it to an allow-list).
- **Rollback:** drop the triggers, `booking_spans`, the new tables and the columns; restore `respond_offer`, `send_offer` and `change_call` from their migrations. Status values `expired`/`cancelled` must be mapped back to `declined` before the old CHECK returns, so the rollback script includes that update.

## 3. Change orders and financial integrity
- **Change orders:**
  - `change_revisions.lines[].category` (jsonb, validated in `propose_change`);
  - `memberships` + `can_approve_changes boolean default true`, `approval_limit numeric null`;
  - `call_changes` + `change_id`;
  - `respond_change` checks the approver limit inside its existing lock.
- **Financial integrity (`finance-integrity.draft.sql`):**
  - `labor_invoice_items` (live shift unique), so a shift can't be on two live labor invoices;
  - `invoices_one_live_final`, and the client cap in `save_invoice` (per-show lock; quote + latest approved change revisions);
  - `rental_offers_one_booked`;
  - append-only `financial_adjustments`, with history triggers on `worked_hours`, `offer_pay`, `invoices` and `labor_invoices`;
  - credit notes (`invoices.kind 'credit'`, `credit_for`).
- **Functions changed:** `propose_change`, `respond_change`, `create_labor_invoice`, `set_labor_invoice`, `labor_billable`, `save_invoice`.
- **RLS:** `labor_invoice_items` uses the same audience as `labor_invoices`. `financial_adjustments` has one policy per ledger (client: planner + production; labor invoice: that labor company + production labor coordinators; crew pay: the person + their labor company; rental: renter + vendor). No write grants.
- **Existing data:**
  - 1 sent and 1 void labor invoice → items backfilled, with the void one's items marked voided;
  - 0 events with more than one live final invoice; 0 invoiced above approved; 0 double-booked rentals. **No cleanup needed.**
  - 2 planner memberships keep unlimited approval.
- **Rollback:** drop the new tables, indexes and triggers; restore the six functions; drop `credit_for` (any credit notes must be voided first; the script refuses otherwise).

## 4. Gear drafting fixes and planner readiness
- **Functions:**
  - `draft_gear_sections`: skip negative-price lines, keeping line numbers (defect A);
  - `trg_quote_gear`: unchanged with B1;
  - new: `trg_quote_approved_immutable` (B1), `event_readiness`, `gear_short_exists` (internal; returns `false` until the availability rule is refactored out of `gear_availability`).
- **Triggers:** `quote_approved_immutable` (before update on quotes).
- **RLS:** none changed. `event_readiness` is granted to `authenticated` and returns null to anyone but planner or production. Internal helpers are revoked from users.
- **Existing data:** 9 sections, 0 from changes, 0 negative change lines today. No backfill. 5 approved quotes become immutable, which matches what the app already enforces.
- **Rollback:** restore `draft_gear_sections` from 20261205010000; drop the trigger and the three functions.

## 5. Rooms and run of show
- **Tables (new):** `rooms`, `ros_items`, `ros_cues`, `ros_history` (append-only).
- **Columns:** `room_id` on `staffing_requests`, `gear_sections`, `event_files` (+ `kind`) and `change_requests`.
- **Functions (new):** `room_save/delete`, `ros_item_save/delete`, `ros_cue_save/delete` (all with `p_version`).
- **Triggers:** the `ros_history` writer.
- **RLS:** as in the #56 permissions table and the decisions section (planner: `all` items, no cues; labor: own departments' cues from 48 h before; crew: their rooms).
- **Existing data:** **0 positions have a room today**, so the backfill is a no-op on the pilot. The duplicate-name check (#56) still runs first.
- **Rollback:** drop the tables and `room_id` columns. Text `room` is untouched.

## 6. Confidential events and profiles
- **Tables (new):** `event_confidentiality` (one restriction per enabling company, `allow_offline` default false), `event_confidentiality_log` (append-only, with removal reasons), `profile_verified_work`, `profile_references`, `profile_share_links`.
- **Functions:**
  - new: `set_event_confidential` (own restriction only, with a reason to lift), `set_event_offline`, `event_is_confidential`, `event_offline_allowed`, `event_public_label`;
  - changed: `open_gigs` (redaction), `pro_profile` (token, scope, disclosure rules), the email templates for confidential shows.
- **App (separate, disabled):** offline endpoints honour `offline_allowed`, and confidential snapshots drop planner and client names (#59).
- **RLS:**
  - the log is readable by admins of the show's production and planner companies only;
  - profile tables: owner-only reads, no write grants.
- **Existing data:** 7 events default to not confidential. No profile rows until people opt in.
- **Finding (pre-existing):** `open_gigs()` shows the event name and venue to every signed-in freelancer browsing open gigs. Confidential shows must be redacted there (draft included).
- **Rollback:** drop the functions, tables and columns; restore `open_gigs`, `pro_profile` and the templates.

## Cross-company permission tests
`tests/e2e/cross-company.e2e.mjs` (#49) **runs against today's schema**, so it pins current behaviour before any migration:
- 10 roles × 8 records (events, offers, technician pay, worked hours, labor invoices, client invoices, rental offers, gear sections);
- direct-write attempts on 5 financial tables by 5 outside roles;
- cross-company RPC misuse (invoice, labor invoice, call change).

Each migration then adds its rows to the matrix:
- 2: `booking_spans` invisible to all users; expiry settings per company.
- 3: `labor_invoice_items` and `financial_adjustments` per ledger.
- 5: rooms, run of show and cues per the #56 table.
- 6: the confidentiality log, and each profile table owner-only.

**Gap found while deriving the matrix, now migration 0:** in-house techs could read *and write* client financials. That covered quotes including drafts, invoices, change prices and quote requests, plus creating and sending invoices, marking them paid, and pricing changes. Fixed in draft PR #62 (app gates) and `financial-privacy.draft.sql`. Verified locally with 8 accounts, including dual-role. With `FIN_FIX=1` the cross-company test switches to the corrected matrix.

## Financial reconciliation: no duplicate charges, by relationship

| Relationship (ledger) | Charge source | What stops it being billed twice | Status |
|---|---|---|---|
| Planner → production (client) | Approved quote | One approved quote per show (`approve_quote`), immutable (B1) | Enforced today in the app; B1 makes it a database rule |
| Planner → production | Change order | Counted once, at its latest approved revision; `respond_change` locks and answers the latest revision only | Enforced today |
| Planner → production | Client invoices | **Today:** nothing stops invoicing more than approved, or two final invoices. **Proposed:** a cap of quote + approved changes under a per-show lock, one live final per show, credit notes for corrections | Proposed (F2); tested with concurrent sends |
| Labor company → production | Labor invoice per shift | **Today:** a `not exists` check without a lock; **two concurrent sends billed the same shift twice** in the local reproduction. **Proposed:** `labor_invoice_items` with a unique live shift | Proposed (F1); tested |
| Labor company → technician | Crew invoice per shift | `crew_invoice_items.offer_id` primary key | Enforced today |
| Hours | Approved worked hours | One `worked_hours` row per booking (primary key); corrections are now recorded (F4) | Enforced; history proposed |
| Production → vendor | Rental | `accept_rental_offer` locks and books once; proposed unique booked offer per request | Enforced in the RPC; index proposed (F3) |
| Technician pay | Pay rate per booking | One `offer_pay` row per offer; rate changes recorded (F4) | Enforced; history proposed |

The same shift on a crew invoice (technician → labor company) and on a labor invoice (labor company → production) is **correct**: two different relationships, so two ledgers. The #61 panels compare them; they never merge them.

## Decisions
All resolved by owner approval 7722109781 (see the top of this document). Cancellation fee values remain pending legal review.
