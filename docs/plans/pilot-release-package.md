# Consolidated pilot release 1: release package (v2, 2026-12-15)

**For ChatGPT's independent review, then the founder's approval. Nothing here has been merged, applied, switched on or deployed.**
Pilot = production (Supabase `vfegzpurhlsdansctrpl`, Vercel production). main = `dd6f769`.

Every feature ships with its switch **off**. Each database change, merge and switch needs its own approval. A new commit on any PR voids an earlier review of that PR.

## 1. Audit of all 36 open PRs (plus #75, created for this check)
Method:
- each head was compared against main: commits ahead and behind, a trial merge, files, SQL, and workflow files;
- every release candidate was then trial-merged together in order (section 3);
- CI was run on that combined tree (#75).

No PR touches workflows, except #49 and #37 (both inactive).

### A. Ready to release (code only; ships off or inert; safe on today's database)
| PR | Head | What goes live with every switch off | Switch | Notes |
|---|---|---|---|---|
| **#55** migration history | `e3166e1` | Nothing (repository files only: 72 files matching production) | — | Merge first. Reviewers: confirm no Supabase GitHub integration auto-applies `supabase/migrations`. |
| **#52** pay transparency | `f38047e` | Display fixes: no "$0" for hidden or missing pay; "—" when there are no rates | `pay_transparency` | |
| **#50** show progress | `4f1a760` | Nothing | `show_progress`, `planner_readiness` | `planner_readiness` stays off until `event_readiness()` exists |
| **#53** consistency checks (stacked on #50) | `6cede23` | Nothing | `consistency_checks`, `check_tasks` | Conflicts with #62; resolution in #75 |
| **#54** mobile change approvals | `826e9d8` | Fix: change-request load errors are shown, not "none yet" | `change_approvals` | Conflicts with #62; resolution in #75 |
| **#60** booking protection (app) | `3a2e67a` | Nothing | `booking_protection` | Conflicts with #52; resolution in #75. Its SQL drafts are superseded by stage 2 and are docs only. |
| **#58** content security policy | `27efd64` | Nothing (`MAVS_CSP` unset) | `MAVS_CSP` | Report-only browser test still pending before any value is set |
| **#65** venue time zones | `c45fde3` | Nothing | `venue_time_zones` | Switch on only after stage 1 |
| **#74** company branding (code) | `0b4b922` | Nothing | `company_branding` | Works with or without its migration (section 5) |
| **#64** access screens (stacked on #62) | `72776f4` | Nothing (`/team/access` returns 404) | `access_admin` | Merge after #62 |

### B. Requires minor corrections (not in release 1)
| PR | Correction needed |
|---|---|
| **Experience stack:** #26 production, #29 labor, #31 planner and #32 staff dashboards; #33 brand tokens | Earlier Release A candidates; never merged. **(1)** They conflict with #62's finance gates in billing, money, show and team pages, so they must be rebased onto #62 without loosening those gates. **(2)** They aren't behind switches. The standing rule ("all new features must ship disabled") needs either switches or an explicit founder exemption for Release A. **(3)** Their heads have changed since the Release A review, so they need fresh CI and review. |
| **#46** (this docs PR) | Docs only. Review and merge. |

### C. Requires database or security approval
| Item | Approval |
|---|---|
| **#62** finance and pay privacy, with **migrations 0 and 0b** (head `f38f9c6`) | Independent security review → founder approval for production database changes. Package: `financial-security-release.md` (#62). |
| **#74 branding migration** (draft + rollback + isolation script) | Independent security review → founder database approval |
| **#48** show-notes lost-update guard | Code and migration go together: the code calls the new function. So it was **reverted out of #75** and needs its own window, migration first. |
| **Stage 1** time foundation (`migration-drafts/1-*.sql`) + Denver mapping | Founder database approval; then `venue_time_zones` can go on |
| **#49** end-to-end pipeline | Workflow activation + 7 image digests (blocked here: `public.ecr.aws` is not allowed by the session network policy) |

### D. Incomplete or unsafe to release now
| PR | Why |
|---|---|
| #59 / #57 offline show-day | Needs `MAVS_CSP=enforce`, the #49 run and a real-device check; no browser testing has been possible |
| #61 change reconciliation (stacked on #54) | Cancellation fees are pending legal review; it must rebase onto #62 |
| #56 rooms (stacked on #53) | Waits on the stage 5 decision |
| #34–#39 older advanced stack (workspaces, run of show, floor plans, branding B, brief planner, integration CI) | They carry their own migrations and Edge Functions; mostly superseded (#56, #49, #74); #34 is the future company switcher |
| #40, #63 | Integration evidence from earlier rounds; superseded by #75 |
| #17, #28, #44, #45, #30 | Research, proposals, landing plans and a process doc; not features |

## 2. Feature switches at release
All are off. The release changes nothing in `MAVS_FEATURES`. Keys and audiences are in [feature-switches.md](feature-switches.md).
Each switch goes on later, one key at a time: Preview first, then Production, with owner approval on #12.

## 3. Integration check: #75 (`claude/pilot-release-1`, do not merge as-is)
main + #55, #62, #64, #52, #50, #53, #54, #60, #58, #65, #74, in that order (Vercel ignores `claude/**` builds).

**Conflicts resolved (none in production code paths beyond combining both sides):**
- `events/[id]/page.tsx` (#53 into #62): #62's finance gate on quotes is kept; #53's department read is added.
- `events/[id]/Changes.tsx` (#54 into #62): #62's read-only viewer role is kept; #54's error reporting is added.
- `FreelancerHome.tsx` and `schedule/page.tsx` (#60 into #52): #52's pay objects (`pay_rate`, `pay_unit`) are kept; #60's `sent_at` and offer notes are added.
- `requests/actions.ts` (#65 into #62): both imports are kept.
- Duplicate `featureOn` imports (caught by typecheck in the first CI run) are removed.

**Result:** CI run 49654406196 on `55eeadd`. Typecheck ✓, unit and render tests **214/214** ✓, `next build` compiled ✓ (76 pages).

**How to merge (founder's choice):**
1. **Recommended:** each PR in section 1A gets its normal code-owner review. Then #75 is rebuilt from the exact approved heads and becomes the single release merge. Production then gets exactly the tree that was tested, with one deploy and one rollback point.
2. **Or** merge each PR in order. The conflict resolutions above then have to be repeated on #53, #54, #60 and #65 at merge time, and each step deploys separately.

## 4. Cross-account regression (full schema, fictional seed, local throwaway Postgres; not the pilot)
**Databases:**
- `before` = today's schema (seeded);
- `after` = migrations 0, 0b and branding applied in release order.

**Accounts:** production admin, two in-house technicians, planner, rival admin, technician who is also a rival admin, technician who is also a planner, labor-department staff, labor company admin and staff, freelancer, anon.

| Suite | Result |
|---|---|
| Client finance read matrix (quotes, invoices, revisions, quote requests, activity, money) | **After:** in-house technicians, the technician + rival admin, the labor company and the freelancer see no client finance. The admin, the planner and labor-department staff are unchanged. Matches the approved design. |
| Finance write tests (RPC and direct-table) | Identical to the recorded approved results. Every technician write is refused. Grants need an admin and a reason; there is no self-grant. |
| Crew pay and roster notes, plus payroll grant lifecycle | Identical to the recorded approved results (production and labor company rules, grant, revoke, leaving the company) |
| Company branding isolation (applied after 0/0b) | **52/52** |
| App RPC compatibility (`rpccompat.py`, every `rpc(...)` call in the release tree) | Against today's schema, the only failures beyond main's 13 known checker false positives are switch-gated or fail-closed calls (`sees_client_finance`, `set_org_branding`, `set_brief_time_zone`, `event_readiness`, `create_brief` with `p_time_zone`). Each is checked in the code: not called while its switch is off, or treated as "no access". After 0/0b, `sees_client_finance` and `set_org_branding` resolve. |
| Rollback compatibility | **Today's main app against the post-migration schema:** same 13 known false positives, no new failures. So the app can be rolled back alone. |
| App-level, per account | 214 unit and render tests in CI. They include the real Shell for 11 branding scenarios and the account-specific page renders (freelancer, production, finance gates). |

**Not run:**
- live-stack end-to-end and browser tests (#49 blocked, above);
- the per-account manual acceptance plan ([stabilization-audit.md](stabilization-audit.md) section 4). The founder runs this on Preview before production.

## 5. Release steps (after approvals)
1. Confirm the point-in-time restore point. Re-read #62's preflight hashes (read-only).
2. **Merge #55**: no runtime change.
3. **Code release:** merge the approved set (section 3) → Vercel production deploy → check the deployment is Ready, with no runtime errors. All switches stay off.
4. **Migration 0, then 0b** (separate approval): `psql -v ON_ERROR_STOP=1 -f …`. Then run #62's post-release checks.
5. **Branding migration** (separate approval). Then switch `company_branding` on in Preview → acceptance → Production.
6. Later windows: #48 (migration then code); stage 1 then `venue_time_zones`; each other switch.
7. Record each applied database change as a migration file after #55.

## 6. Rollback plan
| What | First response | Then | Never |
|---|---|---|---|
| A switched-on feature misbehaves | Remove its key from `MAVS_FEATURES` and redeploy the same build. No data change. | Fix forward in its PR | — |
| Code release | **Vercel Instant Rollback** to the previous production deployment (built from `dd6f769`) | Revert PR: `git revert -m 1 <merge sha>`, through normal review | — |
| Migrations 0 / 0b | Forward-fix only (a function or grant correction). The app can be rolled back on its own: tested above. | Point-in-time restore only for data loss, by founder decision | Restoring the old, vulnerable permissions |
| Branding migration | Switch off: everyone sees MyAVSpace immediately | Forward-fix; `company-branding.rollback-draft.sql` only if the feature must be removed (approval) | — |
| #55 | Revert the commit (repository files only) | — | — |

## 7. Approvals requested (in order)
1. ChatGPT independent review of this package, #75's conflict resolutions and the section 1 classification.
2. Founder: merge method (section 3), then code-owner approvals for the section 1A PRs.
3. Founder: production database approval for 0/0b (after #62's security review), then separately for the branding migration.
4. Founder: whether the Release A experience stack gets switches or an exemption (section 1B).

**Billing:** Stripe is not configured and billing stays off. Turning it on is a separate founder decision. Cancellation fees remain pending legal review.

## 8. After the release
Resume [roadmap.md](roadmap.md), in its order:
1. stage 1 time foundation with the Denver mapping;
2. #49 digests once reachable, then the CSP report-only browser test → offline show-day;
3. stage 2 booking terms;
4. the experience-stack corrections, if approved;
5. company switching (#34) to replace the multi-company branding fallback.
