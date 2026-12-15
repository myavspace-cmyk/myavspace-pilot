# MyAVSpace development roadmap and completion register

Living document, maintained by Claude (implementation) and reviewed by ChatGPT (project director). Updated as PRs merge.
It pairs with [`feature-gap-register.md`](feature-gap-register.md): the register says **what** the product needs, and this roadmap says **when and in what order**.
Status as of **2026-12-14**.

## Working model (founder decision, 2026-12-14)
- Claude and ChatGPT carry development, engineering review and technical QA. **Routine founder smoke tests per PR are dropped.**
- **The founder is involved only for:** business decisions, access restrictions, security approvals, spending, production database changes and required release approvals.
- When the agreed scope is feature-complete and through technical QA, Claude prepares the **founder acceptance-testing package** (see the end of this file).
- **GitHub protections stay as they are:** SondleyMAVS code-owner approval, required `build` check, merge commits only.

## Quality gates (every PR)
| Stage | Checks |
|---|---|
| Before review | CI `build` on the exact head (typecheck, unit and render tests, build). Layout QA of CI renders: desktop, tablet and phone, light and dark. Role-view render tests. Isolated Postgres tests for any database work. Trial merges against dependent branches. |
| Review | ChatGPT engineering review, then SondleyMAVS code-owner approval. No pushes after approval. |
| After merge | Vercel deployment Ready on the merge commit, aliases correct, build log clean, runtime errors and logs checked, signed-out checks of every changed route, read-only database sanity checks, previous deployment kept as the rollback point. |
| Not automated | **Signed-in production checks.** Claude doesn't type account passwords into live sites, and E2E secrets aren't available to automation. These are covered by render and role tests before merge, and finally by founder acceptance. |

## Track A: core platform stabilization (current priority)
| # | Item | Status |
|---|---|---|
| #25 | Freelancer Phase 3 | ✅ **Released** 2026-12-13 (`7f50a5f`) |
| #26 | Production company dashboard | 🔍 Engineering review answered 2026-12-14. Head `81c4e46`, CI ✅ 99/99 (run 49241091654), layout QA ✅ 462 views. **Evidence:** gear access enforced by RLS on every gear table, by `warehouse_shortages()` and by page guards. Fixes: no Gear-list shortcut without access; a gear-check error is shown. New tests: direct-URL blocking, company scoping. Awaiting director clearance and SondleyMAVS approval. |
| #29 | Labor department crew desk | ⏳ Queued behind #26. Head `32f2abe`, CI ✅ 120/120 |
| #31 | Event planner home | ⏳ Queued. Head `7c15402`, CI ✅ 125/125 |
| #32 | Internal staff dashboard | ⏳ Queued. Head `e6b6b71`, CI ✅ 131/131 |
| #33 | Brand colour tokens | ⏳ Queued (approved for Release A). Head `0ca20fb`, CI ✅ 136/136, contrast AA ✅ |
| #47 / #48 | Atomic show-notes save (data integrity, High) | 📝 Draft PR #48 ready for review. **Needs owner approval for the migration.** Not in Release A. |
| — | Pin Node version (`engines` → 22.x); every build currently runs Node 26 | 📌 To do (one-line PR) |
| — | History page: notes lookup by ID list (URL length beyond roughly 200 past shows; fails safe) | 📌 Backlog |
| — | Secure automated E2E (Option B, the director's preference) | 📝 **Draft PR #49** (temporary database, secretless; workflow inactive). Proposal: [`e2e-testing-proposal.md`](e2e-testing-proposal.md). Two tiers: a secretless throwaway stack in CI (builds on #37), and optional read-only production smoke behind a protected environment. **Needs owner approval** for workflow activation. Option A stays the interim gate. |
| — | Multi-company staff: `memberships[0]` from an unordered query picks the "current" company (pre-existing across Shell, crew, find, bulletin, gigs and others) | 📌 Pre-existing. Pilot: no multi-company production members. The real fix is #34's workspace switching; meanwhile, order memberships deterministically (backlog). |

## Track B: brand and public experience
| # | Item | Status |
|---|---|---|
| #44 | Landing page vision expansion | ⏳ After Release A: revalidate against main, then approval. Founder publishes the headline (business decision). |
| #45 | Full landing page editor | 📝 Plan only; deferred until Release A is done and the architecture is reviewed |
| #34 | Workspace switching | ⏳ Advanced stack (ships off); re-sync after Release A |
| #38 | Company and personal accent colours (Branding B) | ⏳ Advanced stack (ships off) |

## Track C: competitive advantage
See the register for detail. **Next P1 items**, after Release A and once Track A is clear:
1. **Rate on every booking offer:** needs a reviewed migration.
2. **Emergency crew replacement broadcast.**
3. **Certificate expiry alerts.**
4. **CSV import and calendar export.**

Advanced stack already built (ships off): #35 room run of show, #36 floor plans, #39 explicit planning company on quote requests (draft migration).

### Next development tasks (director priorities, 2026-12-14)
Each one is a separate scoped draft PR. **DB** = needs a migration, so it gets an isolated database test and owner approval before it's applied.

| Priority | First scoped slice | DB? | Builds on | Status |
|---|---|---|---|---|
| Connected Event Engine | **Show progress tracker:** one lifecycle view per show (quote, staffing, gear, show day, hours, invoices, wrap), computed from existing data, with "what's next and who owns it" | No | Event workspace, existing tables | Next up |
| Intelligent booking and freelancer protection | Show the recorded pay (`offer_pay.pay_rate` / `pay_unit`) on every offer before acceptance; then cancellation and kill-fee terms | First part no; terms yes | `send_offer` already records pay | Slice 1 next; terms need DB |
| Connected labor and equipment | **Consistency check** on the show: crew calls outside show dates, gear window vs show dates, positions with no gear and the reverse, call changes not reflected | No | Staffing, gear, call changes | Planned |
| Structured room details and run of show | Built as #35 (ships off) | Yes (in the stack) | Advanced stack | Waits for the stack re-sync after Release A |
| Live change orders | Mobile-first planner approval of existing priced proposals (`respond_change`) | No | change requests and proposals | Planned |
| Offline show-site functionality | Phase 1 read-only copies built and disabled (#59: endpoints, encrypted store, offline page, service worker, cleanup, Save buttons). E2E suite in #49 | No | Day-of, sheet, paper sign-in | Remaining: CSP report-only browser test (#58, needs browser access), then enforcement; #49 pipeline run (on and shutdown phases); real-device check; security review; owner activation. Phase 2 (offline check-in) later, separate review |

## Track D: business and ecosystem expansion
- **Payments stay disabled.** No provider until a financial architecture and provider decision is approved.
- Venue intelligence, B2B marketplace, AI assistance and industry intelligence: research only.

## Missing or incomplete workflows (from the register and reviews)
- **Signed-in production verification:** see Quality gates.
- **Homes still on the shared page** (pending a product decision): dual-role accounts (freelancer + company) and in-house technicians.
- **Multi-company staff:** dashboards use the first membership; no company switcher until #34.
- **Labor and Warehouse department members** see the production dashboard until #29 and #32 land. No pilot users are affected.
- **Financial connectivity:** invoices are recorded but nothing is paid (by design during the pilot).
- **Offline show-site use, verified credentials, client sign-off on changes:** see register items 3, 2 and 4.

## Housekeeping (reconciled 2026-12-14; nothing closed without approval)
| PR | Contents | Reconciliation | Recommendation |
|---|---|---|---|
| #14 | Early freelancer dashboard (`FreelancerHome.tsx`, `fhome.css`, `freelancer-home.ts`, home routing) | **Fully superseded:** all three files are on `main`, more developed (223, 94 and 64 lines against #14's 183, 41 and 39), via #23 and #25 | **Close** as superseded |
| #17 | Competitor analysis and planner needs (Issue #13): competitors, pain points, pricing hypotheses, Stripe fee models, integrations, risks, research leads | **Not on `main` anywhere.** The register cites the differentiators, but this is the only copy of the research, pricing and Stripe-fee analysis | **Keep; merge as a docs reference** (`docs/research/`). Pricing and Stripe remain owner decisions. |
| #28 | Design proposals: common safeguards, room run of show, floor plans, workspaces, branding overrides | **Not on `main`.** Implemented by #34–#36 and #38, but those PRs only add one activation doc. This is the only design and safeguard record | **Keep; merge as docs with the advanced stack**, noting any deviations from what was built |
| #24 | Coordination bridge v1 | Inactive | **Stays inactive** pending security approval |
| #30 | TOKEN_POLICY into `design/ai-collaboration` | Awaiting review | Review |
| #37 | Local Supabase integration workflow | Inactive. **Foundation for the E2E proposal** | Review with the E2E proposal |
| #40 | Release candidate (integration check) | Don't merge | Refresh after Release A |

## Infrastructure
- **Supabase:** one project (pilot, Pro plan). The preview branch `phase-2-staging` was **deleted** 2026-12-14 (owner approved). Create preview branches only when needed, and delete them right after.
- **Vercel:** production `dpl_3UtLkWFnGRKmVWwbeWHrdBGMkhW1` (`7f50a5f`). Preview deployments for `claude/**` are disabled.

## Definition of done for founder acceptance
The acceptance package is prepared when all of these hold:
1. **Release A is merged and verified** (#25 to #33), and #44 is merged, with or without the headline published.
2. **#48 is merged** after migration approval, or explicitly deferred by the founder.
3. **Every open "incomplete workflow" above** is either done or explicitly accepted as out of scope.
4. **The full CI and layout QA pass on `main`,** and the E2E suite has one clean run (founder-run or approved automation).

The package will contain:
- per-account walkthrough scripts: freelancer, production admin and office, labor department, labor provider, planner, in-house staff, warehouse, MAVS admin;
- expected results for each step;
- known limitations;
- a sign-off checklist.


## Implementation status of open work (2026-12-15)
| PR | What | State | Remaining verification |
|---|---|---|---|
| #26 | Production dashboard (Release A) | Engineering cleared | Code-owner approval; owner release |
| #50 | Show progress tracker | Draft, disabled (`show_progress`) | Layout QA; review |
| #52 | Pay transparency and "$0" fixes | Draft; display disabled (`pay_transparency`) | Review |
| #53 | Labor and equipment checks | Draft, disabled (`consistency_checks`) | Review |
| #54 | Phone change-order approvals | Draft, disabled (`change_approvals`) | #49 change-approval E2E run; review |
| #55 | Migration history reconciliation (repo only) | Draft | #49 isolated rebuild plus `migration list` comparison; review |
| #56 | Rooms panel (crew per room, crew window per day, duplicate-name warning), room suggestions, room on crew calls + rooms/run-of-show DB proposal | Draft, disabled (`room_details`) | Owner answers to 3 questions; DB review; structured run of show needs the reviewed migration |
| #57 | Offline security design | Product decisions approved | Security review |
| #58 | Content security policy | Draft, off (`MAVS_CSP`) | Report-only preview browser test (authorized; blocked on browser access); then the enforcement decision |
| #59 | Offline phase 1 | Draft, disabled (`offline_showday` plus CSP enforce). Engineering-review guide: `docs/plans/offline-engineering-review.md` | See the offline row above |
| #60 | Booking protection (freelancer clash warnings, time-zone and DST aware) + booking DB proposal | Draft, disabled (`booking_protection`). **Product design approved** (2026-12-15); database design not applied | Independent DB security and concurrency review; migration approval; then run the isolated DB tests (#49 `booking-protection.e2e.mjs`); legal review and separate approval of cancellation fee values |
| #61 | Change-order revision diff + crew-hours reconciliation + change-order DB proposal (base #54) | Draft, disabled (`change_reconciliation`); proposal not applied | Review; DB review for categories, approver limits, call-change linkage and the four-ledger reconciliation design |
| — | Profiles: verified work list, references, share links | DB proposal (`profiles-proposal.md`) | Review; migration approval |
| #49 | E2E pipeline (now incl. booking-protection DB tests, skipped until schema exists) | Draft, inactive | 7 image digests; workflow approval |

## Connected Event Operations cycle (2026-12-15): built, disabled

| Item | PR / switch | Status |
|---|---|---|
| Approved changes → gear-plan reconciliation | #61 `gear_reconciliation` | Built. Found that credit lines are drafted as gear and quote re-approvals don't update sections; DB fix proposed (package A2). |
| Accepted rental costs → production view | #61 `change_reconciliation` | Built (admins and labor coordinators only). |
| Labor invoice comparison | #61 `change_reconciliation` | Built: billed vs worked now vs client-approved; minimum call; duplicates; corrections after billing. |
| Planner readiness | #50 `planner_readiness` | App built; needs `event_readiness()` (package A1). Unchanged view until then. |
| Checks → tasks | #53 `check_tasks` | Built on the existing `save_task`; duplicate guard. |
| Rental returns → wrap verification | #53 (`consistency_checks`) | Built: wrap page and event checks. |
| Labor compensation ledger | #61 `change_reconciliation` | Built (labor company admins only). |
| Consolidated DB review package | #46 | [db-architecture-review-package.md](db-architecture-review-package.md): migration order, security model, privacy matrix, verification, owner decisions. |

**Next, pending approvals:**
1. Independent DB review of the package.
2. Owner decisions (package section 8).
3. #49 activation, to run the isolated tests.

## Database architecture and connected operations validation (2026-12-15)
**For engineering review.** Nothing is applied.

| Item | Where | Status |
|---|---|---|
| Booking enforcement (expiry, sweep, overlaps, concurrency) | #60 `booking-enforcement.draft.sql` | Drafted. Verified locally with concurrent sessions. |
| Rooms decisions; ownership, permissions, history | #56 proposal | Three recommendations with examples; append-only `ros_history`. |
| Planner readiness (counts only) | #50 + A1 | App built and disabled; function drafted and verified locally. |
| Confidential events | #46 `confidential-events.draft.sql` | Owner controls and audit log verified locally; redaction plan for gigs, email, offline, bulletin, reports and ads. |
| Financial reconciliation | #46 `finance-integrity.draft.sql` | Labor double-billing race reproduced and fixed; client cap and single final verified under concurrency; adjustment history. |
| Gear drafting defects | #46 `gear-drafting-fix.draft.sql`, #49 `gear-drafting.e2e.mjs`, #61 | A (discount/credit lines) is real and fixed. B is unreachable through the app; guard B1 recommended. Regression tests written. |
| Migration review, existing data, cross-company tests | #46 `db-migration-review.md`, #49 `cross-company.e2e.mjs` | Six migrations documented; pilot counts; 10-role permission matrix on today's schema. |

## Approved decisions: engineering review order (owner, #12 7722109781)
Nothing is applied or installed. Per-migration preflight, tests and rollback: [db-migration-review.md](db-migration-review.md).

| Order | Item | Where | Status |
|---|---|---|---|
| 0 | Financial privacy correction | **Draft PR #62** + `financial-privacy.draft.sql` | App gates built (fail closed, direct URLs, server actions); DB draft verified locally; E2E `FIN_FIX=1` |
| 1 | Time foundation and TBD calls | #60 `time-foundation.draft.sql`, `time-zone-mapping.md` | Verified mapping (1 Denver show); atomic preflight; TBD agreement |
| 2 | Booking protection and enforcement | #60 | Verified with concurrent sessions; needs `btree_gist` installation approval |
| 3 | Change orders and financial integrity | #46 `finance-integrity.draft.sql`, #61 | 20 billing scenarios verified locally; E2E written |
| 4 | Gear drafting fixes and planner readiness | #46, #50, #61 | Verified locally; regression E2E |
| 5 | Rooms and collaborative run of show | #56 | Approved permissions verified locally; E2E written |
| 6 | Confidential events and professional profiles | #46 | Per-company restrictions verified locally; E2E written; profile tests still to write with A4 |

## Database architecture and connected operations validation (2026-12-15, latest)
| Item | Status |
|---|---|
| Financial privacy (0) | #62: executable SQL plus app gates. Full-schema before/after verification (10 accounts; direct API calls; self-grant paths; dual-role; notifications, email, activity log, tasks). Release plan: app first, then the database in one transaction. Integration with #61 previewed in #63 (do not merge). |
| Stages 1–6 | Executable SQL in `migration-drafts/`, applied in order on the full schema and tested. Open: Cedar Point venue confirmation (1); `btree_gist` installation approval (2); independent review per stage. |
| Connected operations | The 7 app-side items are complete and disabled. Planner readiness (#50) matches the stage-4 `event_readiness()` output on the full schema. Gear-drafting defect A and guard B1 are in stage 4. |
| Testing | `tests/fullschema/` harness (#49); #49 unblock steps (7 image digests + activation approval); consolidated [verification-checklist.md](verification-checklist.md). |

## Stabilization round (2026-12-14, P1–P4)
| Priority | Item | Status |
|---|---|---|
| P1 | #62 security review package | Atomic preflight (9 function and 6 policy hashes match production); forward-fix-only recovery; historical exposure review (13 finance activity entries possibly visible to 1 labor and 2 crew test accounts; no amounts; notifications and email clean). New finding: crew pay rates and private notes visible to colleagues → separate draft, **owner decision** |
| P2 | Database integration | Local vs pilot differences documented (comments only, plus `admin_overview`); #55 history = production (72 records); stage files enter after #55; old/new app matrix: today's app works on all stages (431 calls checked); `create_brief` made transition-safe; `btree_gist` in the `extensions` schema |
| P3 | #49 activation | 7 digest commands; file `.github/workflow-drafts/supabase-images.lock`; workflow review in `.github/workflow-drafts/REVIEW.md`. Stays inactive |
| P4 | Stabilization | [stabilization-audit.md](stabilization-audit.md): dependency map, duplicates for owner decision, 0 broken links, account-by-account acceptance plan |

## Owner approvals 7723731707 (2026-12-15): progress
| Item | Status |
|---|---|
| Crew pay and roster-note privacy | Migration 0b in #62: separate payroll authorization; own pay; notes for coordinators only. Full-schema matrix, grant/revoke/leave, dual-role, cross-company. Disclosure audit clean. |
| Cedar Point = America/Denver | Mapping updated (pilot records unchanged). The open brief "Spring Sales Kickoff" is also mapped (Chicago), so it stays awardable. |
| `btree_gist` | Isolated testing only (`extensions` schema) |
| Image digests | **Blocked here:** this session's network policy doesn't allow `public.ecr.aws` (not bypassed). The two-person, two-method procedure and `verify-digests.sh` are ready in #49 |

## Integration round (2026-12-15, after ChatGPT verification)
| Item | Status |
|---|---|
| Portable harness | #49: supports 0b (`FIX0B`); files with their own BEGIN/COMMIT run without `--single-transaction`; pay seed and tests; reproduces the results exactly |
| Access screens | **Draft #64** (off): finance and pay grant/revoke, reasons, change history, company isolation, no self-grant, fails closed without the database update |
| Release package | #62 `financial-security-release.md`: migrations 0 + 0b, access matrix, preflight, steps, forward-fix, checks, disclosure, reviewer checklist |
| Image digests | Still blocked: `public.ecr.aws` not allowed in this session |

## Continuing plan (owner, 2026-12-15): progress
| Item | Status |
|---|---|
| Consistent crew-pay privacy | Migration 0b: one rule for production **and** labor companies (admin or labor department, plus payroll grant). Labor companies get the department setting; backfill and a join default keep today's access. Booking permissions unchanged. Stage 3 pay history follows the same rule. |
| Concurrency | No double crew-invoice payment, grant/revoke races, immediate revocation (`payconcurrency.sh`) |
| Access screens #64 | Crew-pay grants for labor companies too |
| Stage 1 UI | **Draft #65** (off, `venue_time_zones`): required venue zone with no default; awarding a request without a zone asks for one first. Switch on only after stage 1. |
| Next (ships disabled) | Stage 2 UI: labels for `expired`/`cancelled` and the TBD agreement |
| Waiting on environment | #49 image digests (`public.ecr.aws`); CSP browser verification (#58) and offline security tests (#57/#59) need the #49 stack |
