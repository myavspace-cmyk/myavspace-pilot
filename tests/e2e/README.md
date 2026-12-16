# End-to-end tests (draft, not active)

Full workflow and permission tests on a **temporary private database**. Each run builds one from the repo's migrations, seeds a fictional world, runs the tests, and deletes it.
It never touches the pilot or production, and needs **no stored credentials**. The design is in `docs/plans/e2e-testing-proposal.md`; the workflow is `.github/workflow-drafts/e2e.yml` (inactive until owner approval).

| File | What it does |
|---|---|
| `run.mjs` | Orchestrator. Refuses non-loopback targets. Seeds once, then runs every `*.e2e.mjs`. The run password goes only through the environment and is masked. Fails on any skip or zero passes. |
| `seed.mjs` | Creates one account per role the way the product does (pilot invite, then sign-up; the auth trigger adds the profile, membership and roster link), plus five companies and three shows. |
| `lib.mjs` | Loopback checks, clients, the per-run password, log redaction. |
| `access.e2e.mjs` | Cross-company and cross-role restrictions through the API: shows, gear, quotes, admin, direct table writes. |
| `lifecycle.e2e.mjs` | Planner → production → labor → technician: quote, approval, position, routing, offer, acceptance, call change and acknowledgement, hours, review, invoice. Crew pay is never visible to planners or rivals. |
| `change-approvals.e2e.mjs` | Change-order answers through `respond_change`: duplicate submission, stale and revised amounts, unauthorized users, and two devices answering at once (exactly one wins). Backs #54. |
| `warehouse.e2e.mjs` | Inventory, kit, gear list, shortage, rental from another company, delivered, returned. Rivals can't see any of it. |
| `browser.e2e.mjs` | Every role signs in through the real login form at desktop, tablet and phone, in light and dark. Checks: home has no errors and no sideways scroll; refused pages are refused; another company's show is never shown. |
| `schema-parity.sql` / `.mjs` | Fails if the repo's migrations don't rebuild production's schema exactly: functions (comment-insensitive), columns, RLS policies, RLS on/off, indexes, constraints, triggers, table grants and function grants against `fixtures/prod-schema-fingerprint.json` (captured read-only from the pilot). |
| `db-url.mjs` | Loopback-only Postgres URL for the parity check. |

**Roles:**
- planner;
- production admin, production office, Labor department, Warehouse department, in-house technician;
- a rival production company;
- labor provider admin;
- a rental vendor company;
- two freelancers;
- a dual-role (company and freelancer) account.

A MAVS platform admin needs a separate admin invite flow and is a planned addition.

**Not run locally or in CI yet:** these tests need the local Supabase stack (Docker) and the workflow. Every database call was checked statically against the production schema (names, parameters, columns, defaults). The first approved run will show the remaining issues.

**Container pins (before the first isolated run):** `.github/workflow-drafts/supabase-images.lock` still lists 7 PENDING digests. They must be resolved from a machine that can reach `public.ecr.aws` (`docker buildx imagetools inspect public.ecr.aws/supabase/<name>:<tag>` prints the digest) and reviewed. `image-lock.mjs` refuses to start the stack while any digest is PENDING. Migration history is out of scope here: see #51.

## Offline show-day access (`offline.browser.e2e.mjs`, PR #59)
Real browser engines through Playwright: **Chromium with Android emulation (Pixel 7)** and **WebKit with iOS emulation (iPhone 14)**. It runs in two phases of the isolated pipeline:

| Phase | App started with | Env | Covers |
|---|---|---|---|
| on | `MAVS_FEATURES=offline_showday MAVS_CSP=enforce` | `OFFLINE_E2E=1` | Two overlapping shows saved; airplane mode (`setOffline`) and reconnect; no pay offline; interrupted downloads (cut body, reset connection) store nothing; coordinator phones removed after 24 h and the copy deleted after expiry (Playwright clock); sign-out in one tab clears an open offline page in another; account switch leaves no previous copies; revoked booking wiped on reconnect; service worker scoped to `/offline/` caching only the four shell files |
| shutdown | both off | `OFFLINE_E2E=1 OFFLINE_E2E_PHASE=shutdown` | Any page visit purges the device (database, shell caches, worker); endpoints return 404 |

**Pipeline needs:** `npx playwright install --with-deps chromium webkit` (pinned Playwright version from the lockfile), and an app restart between phases. Data is fictional and created through the same RPCs the app uses.

**Still manual, on real devices** (emulation is engine-level): add to home screen and open offline on an Android phone (Chrome) and an iPhone (Safari); iOS storage eviction after 7 days of no use; low-storage behavior.

## Booking protection (`booking-protection.e2e.mjs`)
Skipped until the reviewed booking-protection migration (#60 proposal) is applied to the isolated stack, then run with `BOOKING_SCHEMA=1`. These tests cover:
- simultaneous acceptance from two devices (3 rounds);
- cross-company overlap;
- no freelancer override, with conflicts resolved by the sending company;
- rescheduling attempts by another company, the planner or the technician;
- server-side offer expiry;
- overnight calls and back-to-back calls;
- cross-time-zone calls;
- the spring-forward gap, refused at entry;
- fall-back ambiguity, handled conservatively;
- unknown call times;
- the accepted-terms snapshot, with fees `pending-approval`.

They use fictional data only, on the loopback stack only. They never run against the pilot.

## Cross-company permissions (`cross-company.e2e.mjs`)
These tests run against **today's** schema. They set up one show (production, planner, outside labor, a rental vendor) and check, for each of 10 roles, who can read offers, technician pay, worked hours, labor invoices, client invoices, rental offers, gear sections and the event itself. They also check that no company can write another company's financial rows, and that another production company can't invoice, bill labor or change calls on the show.
- They pin current behaviour, so a migration that widens access fails.
- One pre-existing gap is pinned on purpose: in-house techs can read client invoices.
- The desired rule is a skipped test, pending owner approval.

## Gear drafting (`gear-drafting.e2e.mjs`)
- **Runs now:** an approved quote can't be edited through the app, and defect A is recorded (it flips when the fix is in).
- **With `GEAR_FIX=1`:** discount and credit lines get no sections, line numbers are kept, and the database refuses changes to an approved quote.

## Financial privacy (`financial-privacy.e2e.mjs`, `FIN_FIX=1`)
These need the owner-approved fix, separate from the six migrations, in the isolated stack.
- **RLS:** in-house techs read no quotes, quote revisions, invoices or change prices. Admins, labor coordinators, warehouse staff and the planner are unchanged.
- **RPCs:** totals, quotes, invoices, payments and change pricing are refused for techs.
- **Authorization:** an admin grants with a reason, and only read access follows. Revoking removes it, and both are logged.
- **Dual-role accounts** get no access to this show.
- **Direct URLs:** the money page returns 404; no prices appear on the show, billing or quote-request pages.

With `FIN_FIX=1`, `cross-company.e2e.mjs` also switches to the corrected matrix.

## Financial integrity (`finance-integrity.e2e.mjs`, `FIN_INTEGRITY=1`)
- **Covered:** deposits, installments and the final up to the approved total; approved change orders raise the cap by their latest revision; credit notes (negative, never above the credited invoice); corrections (void and reissue while sent, credit note once paid); two simultaneous labor-invoice sends for one shift; append-only history.
- **Status:** runs after migration 3.

## Rooms and run of show (`rooms-ros.e2e.mjs`, `ROOMS_SCHEMA=1`) and confidential events (`confidential-events.e2e.mjs`, `CONF_SCHEMA=1`)
These run after migrations 5 and 6. They follow the approved permissions:
- **Rooms:** planner-owned agenda; production technical items and cues; crew and labor companies by room and department once advance access opens; append-only history.
- **Confidential events:** per-company restrictions with reasons; offline copies off by default; redaction in the open-gigs marketplace; audit log.

## Unblocking #49: exact remaining steps
Nothing below can be done from the agent environment: the image registry is unreachable from it, and activating a workflow needs approval.

1. **Resolve the 7 image digests** (any machine with Docker; about 5 minutes). For each line of `.github/workflow-drafts/supabase-images.lock`:
   ```sh
   docker buildx imagetools inspect public.ecr.aws/supabase/postgres:17.11.0.006 --format '{{json .Manifest.Digest}}'
   # likewise kong:2.8.1, gotrue:v2.197.0, postgrest:v16.5, storage-api:v1.84.19, realtime:v2.147.1, edge-runtime:v1.77.8
   ```
   Replace each `PENDING` with the 64-hex digest.
2. **Second, independent check of the digests** (a reviewer re-runs step 1 and compares). `image-lock.mjs` refuses PENDING, malformed, duplicate or unexpected entries.
3. **Commit the lock file.** `.github/` is protected for agent PRs, so the founder's account commits it.
4. **Owner approval to activate the workflow:** move `.github/workflow-drafts/e2e.yml` to `.github/workflows/e2e.yml`.
   - The repo is **public**, so standard GitHub-hosted runners cost **nothing**.
   - The workflow needs no secrets.
   - Making it a **required** check is a separate ruleset decision; it can start as optional.
5. **First run:** base suites only (no flags). Expect a few first-run fixes. The calls were checked statically, and the database side also passed the full-schema harness (`tests/fullschema/`).
6. **Staged suites,** each after its migration is in the test stack:

   | Flag | Migration |
   |---|---|
   | `FIN_FIX=1` | 0 |
   | `BOOKING_SCHEMA=1` | 1–2 |
   | `FIN_INTEGRITY=1` | 3 |
   | `GEAR_FIX=1` | 4 |
   | `ROOMS_SCHEMA=1` | 5 |
   | `CONF_SCHEMA=1` | 6 |

   For pre-merge review, an optional job step can apply `docs/plans/migration-drafts/*.sql` after `supabase start`. Not added yet: it changes the workflow.

**Already handled:** event inserts go through `withTz()`, so the suites work both before and after stage 1 makes `events.time_zone` required.
