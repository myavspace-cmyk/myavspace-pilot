# Consolidated V1 release: release package (v4, 2026-12-15)

**For ChatGPT's independent review, then the founder's approval.** Nothing here has been merged, applied, switched on or deployed. Pilot = production (Supabase `vfegzpurhlsdansctrpl`, Vercel). main = `dd6f769`.

**v4 (founder decisions 2026-12-15 17:05):**
- **Added to V1:** #33 (`7d9dd74`, test fixed), #48 (`fedadd2`, migration first), and #44 through **#77** (`c03d465`, ships off behind `landing_vision`, which also keeps today's default copy).
- **Strict ordering:** 0 → 0b (#62 `b3ecd32`; fresh review requested).
- **Node:** pinned to 22.x (**#78** `6570848`).
- **Time zones:** stage 1 and the Denver mapping verified on the full V1 chain.
- **Deploy check:** `release/verify-deploy.sh` confirms that production runs exactly the tested tree.
- **E2E:** the digest job is prepared, inactive, for approval (#49 `778f308`).
- **Rebuilt candidate:** **#75 `7b5b37e`**, CI **287/287** and build ✓. `rebuild-rc.sh` from the 17 approved heads reproduces it exactly.

Sections 1–10 below are v3. Where v4 differs, the lines above and the [activation register](v1-activation-register.md) (rev 2) take precedence.

**v3 changes,** answering the director's 12 items from 2026-12-15 16:49 (section 9 maps each one):
- single release candidate, rebuilt by script;
- experience stack behind switches (#76);
- intermediate-stage proof;
- #55 auto-migration check;
- security packet;
- lifecycle review;
- activation register;
- deferred-feature review.

**Companion documents:**
- [security-review-packet.md](security-review-packet.md): migrations 0, 0b and branding; intermediate stages; #55.
- [v1-activation-register.md](v1-activation-register.md): five gates for each feature.
- [event-lifecycle-review.md](event-lifecycle-review.md): 15 stages × 9 account types.
- [pilot-release-evidence/](pilot-release-evidence/): raw test outputs.
- [release/rebuild-rc.sh](release/rebuild-rc.sh) with [release/approved-heads.txt](release/approved-heads.txt).

## 1. Classification (37 open PRs incl. #75 and #76)
### A. Ready to release (code; ships off or inert; safe on today's database)
| PR | Head | Always-on effect | Switch |
|---|---|---|---|
| #55 migration history | `e3166e1` | None (repository files) | — |
| #52 pay transparency | `f38047e` | No "$0" for hidden or missing pay | `pay_transparency` |
| #50 show progress | `4f1a760` | None | `show_progress`, `planner_readiness` |
| #53 consistency checks | `6cede23` | None | `consistency_checks`, `check_tasks` |
| #54 mobile change approvals | `826e9d8` | Load errors shown | `change_approvals` |
| #60 booking protection | `3a2e67a` | None | `booking_protection` |
| #58 CSP | `27efd64` | None (`MAVS_CSP` unset) | `MAVS_CSP` |
| #65 venue time zones | `c45fde3` | None | `venue_time_zones` |
| #74 company branding (code) | `0b4b922` | None | `company_branding` |
| #64 access screens (after #62) | `72776f4` | None (404) | `access_admin` |
| **#76 experience stack** (#26, #29, #31, #32 + switches + #62 merged) | `3950028` | Office pages refuse in-house technicians, and the menu hides them (protective) | `production_home`, `crew_desk_home`, `planner_home`, `staff_home` |

### B. Requires minor corrections
| Item | Correction |
|---|---|
| **#33 brand tokens.** Part of approved Release A and the V1 definition of done. | Merges cleanly onto the release candidate. One test fails: `tokens.test.mjs` forbids the brand hex outside `tokens.css`, and #74's colour picker needs it as its default value. Fix: one allow-list line in #33's test. It is a global colour refinement (`--pri` becomes #8208C9), not a feature. **Founder: include in release 1 or keep deferred?** |
| **0b ordering (optional).** | 0b applies without 0 and is safe either way. A strict-order preflight is the reviewer's choice; it would change #62's head. |
| **Preview environment variable.** | `MAVS_CSP=report-only` is left over on the `claude/csp-report-only` Preview deployment from an earlier test (marked "remove after testing"). The founder can delete it. |

### C. Requires database or security approval
In the founder's priority order:
1. #62 migrations 0 and 0b;
2. the #74 branding migration;
3. #48 (migration first, then code; reverted out of the candidate);
4. stage 1 with the Denver mapping (then `venue_time_zones`);
5. #49 workflow activation and image digests.

### D. Incomplete or unsafe now
- #59 and #57 offline;
- #61 (cancellation fees pending legal review);
- #56 rooms;
- #34–#39 older stack;
- #40 and #63 (superseded evidence);
- #17, #28, #44, #45, #30: research, proposals and process. #44 is in the V1 definition of done; see section 8.

## 2. The single release candidate (items 1, 2, 12)
**#75 `claude/pilot-release-1` @ `323b1ac`** is test-only evidence. It is main plus, in order: #55, #62, #64, #52, #50, #58, #74, #53, #54, #60, #65, #76. #48 is merged then reverted, so it nets to zero.
- **CI run 49657519716:** typecheck ✓, **274/274** unit and render tests, build compiled ✓ (76 pages).
- **#76 CI:** 140/140, compiled ✓.

**Conflict resolutions (all reviewed in #75):**
- every resolution keeps #62's gates;
- the finance gate calls match #62 file by file (billing 2, money 4, show page 6, quote request action 2, page 2, finance-access 3).

**Final release merge:** `release/rebuild-rc.sh` rebuilds the candidate from main and the **approved** heads.
- It refuses if any head differs from `approved-heads.txt`.
- Each conflict takes the reviewed resolution from #75.
- The result must be **byte-identical** to the tested #75 tree.
- **Tested today:** the rebuild of all 12 heads reproduced `323b1ac` exactly ("VERIFIED: identical outside docs").
- Any new commit on a PR means a new review, a new line in the heads file, a new #75 run, then the rebuild.

## 3. Switches at release
All are off. `MAVS_FEATURES` is not set in any Vercel environment today. The release changes no environment variable.

## 4. Cross-account regression
Full schema, fictional seed, local throwaway database; never the pilot. Details in the security packet, section 5.
- **Finance reads** are closed for technicians, the labor company and freelancers; other accounts are unchanged.
- **Write and pay suites:** identical to the approved results.
- **Branding isolation:** 52/52 (also after 0 and 0b).
- **Definer-function audit:** 24/24 with `search_path=""` and no anon execute.
- **RLS:** on for all 14 sensitive tables, with no direct writes.
- **App RPC compatibility** (443 calls):
  - on today's schema, the only new unresolved calls are switch-gated or fail closed;
  - today's main app on the migrated schema shows no new failures.

## 5. Intermediate stages (item 5)
No state widens exposure. The order S0 today → S1 app → S2 migration 0 → S3 0b → S4 branding narrows it at each step. Migration 0b alone is also safe. The table and evidence are in the security packet, section 6.

## 6. Release steps (after approvals)
1. **Prepare:**
   - the founder confirms the point-in-time restore point;
   - the founder confirms the Supabase GitHub integration has "Deploy to production" off (security packet, section 7);
   - re-read #62's preflight hashes (read-only).
2. Run `rebuild-rc.sh` on the approved heads. Then merge with a merge commit, through code-owner review, and Vercel deploys. Check that the deployment is Ready, with no runtime errors. **All switches stay off.**
3. Apply migration 0, then 0b, each separately approved. Run #62's post-release checks.
4. Apply the branding migration, separately approved.
5. **Each switch,** one at a time with approval: Preview → acceptance on Preview → Production. Record it in the activation register.
6. Record each applied migration as a file after #55.

## 7. Rollback plan
| What | First response | Then | Never |
|---|---|---|---|
| A switch misbehaves | Remove the key and redeploy the same build | Fix forward | — |
| Code release | Vercel Instant Rollback to the `dd6f769` deployment | Revert PR `git revert -m 1` | — |
| Migrations 0 / 0b | Forward-fix. The app rolls back on its own (tested). | Point-in-time restore only for data loss, by founder decision | Restoring the vulnerable permissions |
| Branding migration | Switch off | Forward-fix; rollback draft only if the feature must go | — |
| #55 | Revert (repository files only) | — | — |

## 8. Deferred features against the V1 roadmap (item 10)
Checked against `roadmap.md`, "Definition of done for founder acceptance" and Tracks A–C. Each row needs a founder or director decision before it moves to post-release development.

| Deferred item | In the approved V1 definition? | Recommendation |
|---|---|---|
| #33 brand tokens | **Yes** (Release A) | Include, with the one-line test fix (section 1B) |
| #48 show-notes guard | **Yes:** "merged after approval **or explicitly deferred**" | Its own window right after 0/0b (migration then code), or an explicit deferral |
| #44 landing vision | **Yes:** "merged, headline optional" | Revalidate against main, then founder review. Not in this candidate. |
| E2E clean run (#49) | **Yes:** "one clean run" | Blocked (item 7, section 10). The alternative is the founder-run manual acceptance. |
| Stage 1 time zones + #65 | Track A "incomplete workflows" (done or accepted out of scope) | Next database window after branding |
| Stage 2 offer statuses and terms; rate on every offer | Track C P1 (after Release A) | Post-V1 |
| #61 reconciliation / cancellation fees | No; pending legal review | Post-V1 |
| #59 / #57 offline show-day | No (Track C) | Post-V1, after CSP enforce and E2E |
| #56 rooms; #34–#39 advanced stack | No (Track B/C, ships off) | Post-V1. #34 replaces the multi-company branding fallback. |
| Pin Node 22.x (`engines`) | Track A to-do | One-line PR before the final rebuild (recommended) |

## 9. The director's items
| # | Item | Status |
|---|---|---|
| 1, 2, 12 | Single candidate from approved heads; #75 stays evidence; rebuild and retest | Done (section 2). The final rebuild runs once heads are approved. |
| 3 | Switches for the experience stack, #62 preserved | Done: #76 |
| 4 | Security review priority 0 → 0b → branding | Packet ready for independent review |
| 5 | No exposure at intermediate stages | Verified (section 5) |
| 6 | #55 can't trigger migrations | Verified, plus one dashboard confirmation for the founder |
| 7 | Image digests and live E2E | **Blocked** (section 10) |
| 8 | Event lifecycle across accounts | Code and database review done; live click-through pending |
| 9 | V1 activation register | Done |
| 10 | Deferred features against V1 | Section 8; decisions needed |
| 11 | Stripe disabled | Confirmed: `NEXT_PUBLIC_BILLING_ENABLED=false` in all Vercel environments, and no Stripe variables exist |

## 10. Blocker: image digests and live E2E (item 7)
- **What I tried:** a read-only GitHub Actions job resolving the seven digests by two methods. It would run only for a test-only PR (#75 + #49), with no secrets, a read-only token and $0 cost.
- **Outcome:** this session's automatic safety check **refused** pushing it, as a workflow activation. Nothing was pushed and no workflow is active.
- **Ways forward (founder's choice):**
  - **(a) Founder approves running that job:** the proposal is ready as `e2e-digests.yml`, the job body exactly as described. A second person independently verifies with `tests/integration/verify-digests.sh`, as #49 requires.
  - **(b) Founder allows `public.ecr.aws`** for this session's network (Claude settings → Capabilities). The digests are then resolved here, and CI verifies them.
  - **(c) Founder or ChatGPT runs** the one-line resolution in #49's `REVIEW.md` on any machine with Docker.
- **After that:** the founder approves activating `e2e.yml` (workflow_dispatch first) to get the clean run the V1 definition of done needs.

## 11. v4 release sequence (supersedes section 6)
1. **Prepare:**
   - the founder confirms the restore point;
   - the founder confirms Supabase "Deploy to production" is off;
   - re-read preflight hashes (read-only);
   - re-check the event and open-brief lists against the stage 1 mapping (read-only).
2. **#48 migration** (approval): additive. The old app is unaffected.
3. **Code:** run `rebuild-rc.sh` on the approved heads, then merge with a merge commit after code-owner review. Vercel deploys. Then run `verify-deploy.sh <#75 head> <merge> <deployed sha>`. All switches stay off.
4. **Migration 0, then 0b** (approval; the order is enforced by 0b's preflight). Then #62's post-release checks.
5. **Branding migration** (approval).
6. **Stage 1 with the reviewed pilot mapping** (approval). Then `venue_time_zones`.
7. **Switches,** one at a time: Preview → acceptance → Production. Record each in the register.
8. **V1 acceptance:** the founder runs the per-account walkthrough. The E2E clean run happens once the digest job and E2E activation are approved.

**Rollback (section 7) also covers:**
- **#48:** revert the code; the function stays and is harmless.
- **Stage 1:** forward-fix (its rollback risk is in the migration-drafts README).
- **`landing_vision`:** switch off.
