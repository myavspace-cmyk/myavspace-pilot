# MyAVSpace V1 release package: V5 (authoritative, 2026-12-15)

**This is the only release instruction document.** It replaces v1–v4 in full; earlier versions are in git history only.
- **Status:** nothing has been merged, deployed, switched on or applied. Every step below needs the approval named for it.
- **Pilot = production:** Supabase `vfegzpurhlsdansctrpl`, Vercel project `myavspace-pilot`. main = `dd6f769`.
- **Companion documents (evidence, not instructions):**
  - [security-review-packet.md](security-review-packet.md)
  - [v1-activation-register.md](v1-activation-register.md)
  - [event-lifecycle-review.md](event-lifecycle-review.md)
  - [pilot-release-evidence/](pilot-release-evidence/)
  - [feature-switches.md](feature-switches.md)

## 1. What V1 contains
### 1.1 Code (merged once, as one release candidate)
Order and heads are fixed in [release/approved-heads.txt](release/approved-heads.txt). Each head needs code-owner review; a new commit needs a new review and a new line in that file.

| # | PR | Head | CI on that head | Switch (all off at release) |
|---|---|---|---|---|
| 1 | #78 Node 22.x pin | `6570848` | 72/72 | — |
| 2 | #55 migration history (repository only) | `e3166e1` | ✓ | — |
| 3 | #48 show-notes lost-update guard | `fedadd2` | 75/75 | — (its migration first) |
| 4 | #62 client finance, crew pay privacy (security fix) | `b3ecd32` | 80/80 | — (always on) |
| 5 | #64 finance and pay access screens | `72776f4` | ✓ | `access_admin` |
| 6 | #52 pay transparency | `f38047e` | ✓ | `pay_transparency` |
| 7 | #50 show progress | `4f1a760` | ✓ | `show_progress`, `planner_readiness` |
| 8 | #58 content security policy | `27efd64` | ✓ | `MAVS_CSP` (unset) |
| 9 | #74 dynamic company branding | `0b4b922` | 90/90 | `company_branding` |
| 10 | #53 consistency checks | `6cede23` | ✓ | `consistency_checks`, `check_tasks` |
| 11 | #54 mobile change approvals | `826e9d8` | ✓ | `change_approvals` |
| 12 | #60 booking protection | `3a2e67a` | ✓ | `booking_protection` |
| 13 | #65 venue time zones (UI) | `c45fde3` | ✓ | `venue_time_zones` |
| 14 | #76 role dashboards (#26, #29, #31, #32), switches + #62 preserved | `3950028` | 140/140 | `production_home`, `crew_desk_home`, `planner_home`, `staff_home` |
| 15 | #33 brand colour tokens | `7d9dd74` | 136/136 | — (visual refinement) |
| 16 | #44 landing vision | `1a764ec` | ✓ | via #77 |
| 17 | #77 landing vision switch | `c03d465` | 77/77 | `landing_vision` (off also keeps today's default copy) |

**Always on at release:**
- #62's finance and pay privacy;
- #52's "no $0 for hidden pay" display fix;
- #54's load-error display;
- #76's office-page guard for in-house technicians (only narrows access);
- #33's brand colour tokens.

### 1.2 Tested release candidate
**#75 `claude/pilot-release-1` @ `7b5b37e`** is test-only evidence and is never merged as-is.
- **CI** run 49660279870 on Node 22: typecheck ✓, **287/287** unit and render tests, `next build` compiled ✓ (76 pages).
- **Conflict resolutions:** they keep #62's finance gates; the gate calls match #62 file by file. Each resolution is listed in #75.
- **Rebuild:** `release/rebuild-rc.sh 7b5b37e release/approved-heads.txt` rebuilds from main and the 17 heads. It refuses any changed head and takes the reviewed resolutions. **It reproduced `7b5b37e` byte for byte** ("VERIFIED: identical outside docs").

### 1.3 Database changes, in this order only
| Step | File | Preflight | Approval |
|---|---|---|---|
| D1 | #48 `supabase/migrations/20261213160000_show_note_checked_save.sql` (additive) | — | Founder (database) |
| D2 | Migration 0: `docs/plans/financial-privacy.migration-draft.sql` (#62) | 9 function and 6 policy hashes from production; not already applied | Founder, after independent security review |
| D3 | Migration 0b: `docs/plans/crew-compensation-privacy.migration-draft.sql` (#62) | Its own hashes, **and refuses unless D2 is applied exactly as reviewed** | Founder, after independent security review (the strict order is new: fresh review) |
| D4 | Branding: `docs/plans/company-branding.migration-draft.sql` (#74) | Required functions; bucket and policies absent | Founder, after independent security review |
| D5 | Stage 1: `migration-drafts/1-time-foundation.pilot-mapping.sql` + `1-time-foundation.sql`, in one transaction | Every event has a reviewed zone (the pilot's 7 events and 1 open brief match the mapping; Cedar Point Gala = America/Denver) | Founder (database). Required before final V1 acceptance. |

## 2. Gate: a clean end-to-end run is required before any production deployment
No production merge or deploy happens until all of these hold:
1. **Image digests:**
   - the seven are resolved by the approved read-only job (`e2e-digests.yml`, after ChatGPT's review of the exact file, on a test-only PR off #75 + #49);
   - they are **independently verified** by a second person on a different machine with `tests/integration/verify-digests.sh`;
   - they are committed to the lock.
2. **E2E activation:** `e2e.yml` gets its own review and founder approval, then runs on the test-only PR. It runs on the throwaway local stack:
   1. production-parity check;
   2. the V1 database sequence D1–D5 applied in order (`tests/e2e/apply-sequence.sh`);
   3. the release candidate built and served;
   4. every E2E suite with every switch off.
3. **That run is clean:** zero failures and zero skips. The run ID and head are recorded on #12.
4. **No code change after the run:** if anything in the candidate changes, rebuild (1.2) and rerun.

## 3. Release sequence (each step needs its approval; stop on any failure)
1. **Preconditions:**
   - the E2E gate (section 2) passes;
   - the independent security review of D2–D4 is complete;
   - code-owner approvals cover all 17 heads.
2. **Preparation (founder):**
   - confirm a point-in-time restore point;
   - Supabase GitHub integration: **passed**. The founder confirmed on 2026-12-15 that GitHub is not connected (register, preconditions). Re-check on release day that it is still disconnected; it stays disconnected;
   - run `release/preflight-readonly.sql` against production (read-only transaction, rolled back; last result 2026-12-15: all passed);
   - re-check the event and open-brief lists against the D5 mapping (read-only).
3. **D1** (#48 migration). The deployed app doesn't call it yet.
4. **Code:**
   - run `rebuild-rc.sh`, then merge with a merge commit;
   - Vercel builds production;
   - run `release/verify-deploy.sh 7b5b37e <merge> <deployed sha>`, which must report VERIFIED;
   - check that the deployment is Ready with no runtime errors.
5. **D2, then D3.** Run #62's post-release checks: role-by-role and read-only SQL.
6. **D4**, then a branding read-only check.
7. **D5**, then a read-only zone check.
8. **Switches:** one key at a time, with approval: Preview → acceptance by the affected roles → Production. Record each in the activation register.
   - `access_admin` only after D2 and D3;
   - `venue_time_zones` only after D5;
   - `planner_readiness` stays off: `event_readiness()` isn't in V1.
9. **V1 acceptance:** the founder runs the per-account walkthrough (stabilization audit §4) on production, then signs off "customer ready" in the register.

**Not in V1:**
- Stripe and billing (stay disabled until separately configured, reviewed and tested);
- cancellation fees (pending legal review);
- the items in section 6.

## 4. Why no step exposes more financial information than today
Exposure is measured at the database: what each account can read with its own sign-in through the API. The full evidence is in security packet sections 6 and 8.
- **Today:** client finance is exposed to in-house technicians, the labor company and freelancers; crew pay is exposed to technicians (pre-existing).
- **D1:** unchanged.
- **Code deploy:** the UI already hides finance from technicians (fail closed); the database is unchanged.
- **D2:** client finance closed.
- **D3:** crew pay and notes closed.
- **D4 and D5:** unchanged.
- **Ordering:** each migration is one transaction, and D3 can't run before D2.
- **Rollback:** today's app on the migrated database shows no new failures.

## 5. Rollback
| What | First response | Then | Never |
|---|---|---|---|
| A switch | Remove the key; redeploy the same build | Fix forward | — |
| Code release | Vercel Instant Rollback to the `dd6f769` deployment | Revert PR (`git revert -m 1 <merge>`), reviewed | — |
| D1 (#48) | Leave it: additive and harmless if unused | — | — |
| D2 / D3 | Forward-fix; the app can roll back alone (tested) | Point-in-time restore only for data loss, by founder decision | Restoring the vulnerable permissions |
| D4 branding | Switch off | Forward-fix; `company-branding.rollback-draft.sql` only to remove the feature (approval) | — |
| D5 stage 1 | Forward-fix (rollback risk in the migration-drafts README) | — | — |
| `landing_vision` | Switch off | — | — |

## 6. Outside V1 (post-release roadmap, in order)
1. Stage 2: offer statuses and booking terms; rate on every offer.
2. CSP report-only browser test → enforce → offline show-day (#59/#57).
3. #61 reconciliation (cancellation fees once legal review is done).
4. #56 rooms (stage 5).
5. #34 company switching, which replaces the multi-company branding fallback.
6. The rest of the #35–#39 advanced stack.
7. `event_readiness()` for `planner_readiness`.

## 7. Open items needing decisions
1. **ChatGPT:**
   - review of the exact `e2e-digests.yml` (blob `eddb963`), requested on #12;
   - fresh security review of #62 `b3ecd32` (strict order), then D2–D4 as a whole;
   - review of `e2e.yml` before its separate activation.
2. **Founder:**
   - the digest job runs after ChatGPT's review (already approved);
   - activation of `e2e.yml` (separate);
   - code-owner approvals;
   - database approvals D1–D5;
   - delete the leftover Preview variable `MAVS_CSP=report-only` on `claude/csp-report-only`.
