# Consolidated pilot release package (2026-12-15)

**For independent review. Nothing listed here has been merged, applied, switched on or deployed.** Pilot =
production (Supabase `vfegzpurhlsdansctrpl`, Vercel production). Main is at `dd6f769`.

Every item ships with its switch **off**. Each database change, each merge and each switch needs its own approval.
Heads and CI are as of this commit; re-check them before each approval, because a new commit voids an earlier
review.

## 1. What is in the release, in waves
### Wave 0: before anything else
| Item | Head | CI | What it needs |
|---|---|---|---|
| Restore point | — | — | The owner confirms that a point-in-time restore point exists on the day of each database step. |
| **#55** migration history (repository only: 72 files match production) | `e3166e1` | build ✓ | Review and merge. Every later database step is recorded as a migration file after it. |
| **#46** register, roadmap, migration drafts, this package | this branch | docs | Review and merge |

### Wave 1: security, required before real companies use the pilot
| Item | Head | CI | Database | Switch |
|---|---|---|---|---|
| **#62** client finance and crew pay privacy: app gates, fail closed | `f38f9c6` | build ✓ | Migration 0 + 0b, with preflight hashes ([financial-security-release.md](financial-security-release.md) in #62) | none (fix) |
| **#64** finance and pay access screens (stacked on #62) | `72776f4` | build ✓ | uses 0/0b | `access_admin` (off) |

Order: review #62 → deploy app → apply 0 → apply 0b → post-release checks (in #62's package) → merge #64 with the switch off.
Recovery is forward-fix only. Old permissions are never restored.

### Wave 2: code only, ships off, safe on today's database
| PR | Head | CI | Switch | Notes |
|---|---|---|---|---|
| **#52** pay transparency | `f38047e` | build ✓ | `pay_transparency` | Includes always-on display fixes (no "$0" for hidden pay) |
| **#50** show progress | `4f1a760` | build ✓ | `show_progress` | `planner_readiness` waits for `event_readiness()` |
| **#53** consistency checks (stacked on #50) | `6cede23` | build ✓ | `consistency_checks`, `check_tasks` | Merge after #50 |
| **#54** mobile change approvals | `826e9d8` | build ✓ | `change_approvals` | Includes an always-on error-display fix |
| **#60** booking protection (app part) | `3a2e67a` | build ✓ | `booking_protection` | Its SQL is superseded by stage 2 |
| **#58** content security policy | `27efd64` | build ✓ | `MAVS_CSP` unset = off | Browser testing is still pending (see section 4) |
| **#74** company branding (code) | `0b4b922` | build ✓ (90/90 unit, compiled) | `company_branding` | Works with or without its migration. See wave 3. |

### Wave 3: database changes, each approved separately
| Change | Where | Status |
|---|---|---|
| **Company branding**: `org_branding`, `set_org_branding()`, private `org-logos` bucket, storage policies | #74 `docs/plans/company-branding.migration-draft.sql`, rollback draft, isolation script | **52/52 isolation checks pass** on the full schema (seed). Ready for independent security review. |
| Show notes lost-update guard | #48 | Draft with migration; review |
| Stage 1: time foundation, with the **#65** zone picker (`venue_time_zones`, `c45fde3`, build ✓) | `migration-drafts/1-*.sql` | The switch goes on only after stage 1 |
| Stages 2–6 | `migration-drafts/` | Later releases; owner decisions recorded |

### Not in this release
- **#59 / #57 offline show-day:** needs `MAVS_CSP=enforce` and browser testing, which is blocked (section 4).
- **#61 change reconciliation:** cancellation fees stay pending legal review. Payments are disabled; no fee is ever charged.
- **#56 rooms:** waits on the stage 5 decision.
- **Evidence only:** #63 and #40.
- **Superseded or older stacked drafts:** #29–#39, including #33, #34 and #38 (see the company branding notes below).

## 2. Company branding (#74) summary for reviewers
| Point | Behaviour |
|---|---|
| **Account types** | Freelancers and members of several companies see MyAVSpace. A one-company member sees that company's logo, name, slogan and colour. A MAVS admin sees MyAVSpace in `/admin`; elsewhere the normal rule applies. |
| **Several companies** | Secure switching does not exist on main (draft #34). The MyAVSpace fallback is documented as temporary. |
| **Unchanged** | Semantic status colours, the watermark only on Home, light and dark modes, typography, 4px corners. |
| **Cost** | Standard feature, not a paid add-on. |
| **Screenshots** | Real Shell renders printed by CI run 49651801382, then photographed (desktop and mobile, 14 scenarios). |
| **Overlap** | #38's company accents overlap with #74. The recommendation is to retire that part of #38. |

## 3. Owner approvals needed (none requested again for things already approved)
1. Independent review, then merge of #62. Then applying migrations 0 and 0b (production database).
2. Independent security review of the company-branding migration, then applying it (production database).
3. Merging each wave 2 PR (code-owner review by SondleyMAVS).
4. Each switch, by key and environment (Preview, then Production), as in [feature-switches.md](feature-switches.md).

## 4. Known gaps (blockers, stated plainly)
- **Live end-to-end runs (#49) are blocked.** Seven container image digests can't be fetched from this environment (`public.ecr.aws` isn't allowed by the session's network policy). The per-account acceptance plan in [stabilization-audit.md](stabilization-audit.md) section 4 has therefore not been run on a live stack. Everything listed passed CI build and unit tests; database parts passed the full-schema harness.
- **CSP and offline browser testing** depend on that same stack.
- **Billing:** Stripe is not configured, and payments stay off for the pilot. Turning billing on is a separate owner decision.

## 5. Post-release checks (per wave)
- **Wave 1:** the checks in #62's package (section 6 there).
- **Wave 2, for each switch turned on:** sign in as each affected role on Preview and record the result on #12.
- **Branding:**
  - with the switch on, sign in as a company admin, a technician, a freelancer, a member of two companies and a MAVS admin on `/admin`;
  - compare the result with the screenshots;
  - set a colour, slogan and logo as an admin; a technician can't open the settings;
  - read-only SQL: `select count(*) from org_branding` matches the companies that set branding.
