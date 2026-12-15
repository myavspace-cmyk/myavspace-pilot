# V1 feature activation register (2026-12-15, rev 4; follows the V5 release package)

Each feature moves left to right through five gates. Each gate is a separate approval; nothing is ticked on someone's word without evidence.

**Before any production deployment:** a clean E2E run (V5 package, section 2) is required.

## Release preconditions
| Check | Status | Evidence |
|---|---|---|
| Merging migration files can't trigger production migrations (Supabase GitHub integration) | ✅ **Passed** 2026-12-15 | **Founder confirmation** (#12, 18:02): verified in the Supabase Integrations dashboard on the main branch; GitHub is **not connected** to the project. **Supporting evidence:** #55's 72 files equal production's 72 versions; 40 merged files were never auto-applied; no Supabase checks or bots; no repository step applies migrations (security packet, section 7). **Standing rule:** GitHub stays disconnected; every production migration needs separate founder approval. |
| Production still matches the reviewed preflights (D2, D3, D4), read-only | ✅ 2026-12-15 (re-run on release day) | `release/preflight-readonly.sql` against production in a read-only transaction, rolled back: all passed (`production-preflight-readonly.txt`) |
| D5 mapping matches production's events and open briefs | ✅ 2026-12-15 (re-check on release day) | 7 events + 1 open brief, read-only |
| Clean E2E run on the release candidate | ☐ | V5, section 2 |
| Independent security review of D1–D5 (incl. #62 `b3ecd32`) | ☐ (with ChatGPT) | Security packet, sections 8–9 |
| Code-owner approvals for the 17 heads | ☐ | `release/approved-heads.txt` |
| Point-in-time restore point confirmed (release day) | ☐ | Founder |

| Gate | Meaning | Evidence |
|---|---|---|
| **Code merged** | On main through code-owner review | Merge commit |
| **Database ready** | Its migration is applied to the pilot, or it needs none | Migration file after #55, plus read-only checks |
| **Enabled** | Its switch is on in Production (`MAVS_FEATURES`, or `MAVS_CSP` for the content security policy) | Vercel environment and a #12 record |
| **Acceptance tested** | Each affected account was checked on Preview, and then Production, against [stabilization-audit.md](stabilization-audit.md) §4 | Record on #12 |
| **Customer ready** | Founder sign-off: help text, support, no open blocker | Founder on #12 |

**Status as of this commit:** nothing below has passed the first gate yet.
- **Vercel today:** `MAVS_FEATURES` is not set and `NEXT_PUBLIC_BILLING_ENABLED=false` in every environment. No Stripe variables exist.
- **Leftover to clean up:** `MAVS_CSP=report-only` on the Preview deployment of the `claude/csp-report-only` branch only, from the earlier test. It is marked "remove after testing", so the founder can delete it.

Legend: ☐ not yet · — not needed · ⛔ blocked.

## Release 1 (pilot V1)
| Feature | PR | Switch | Database prerequisite | Code merged | Database ready | Enabled | Acceptance tested | Customer ready |
|---|---|---|---|---|---|---|---|---|
| Migration history (repository only) | #55 | — | — | ☐ | — | — | — | — |
| **Client finance privacy** (security fix, always on) | #62 | — | Migration 0 | ☐ | ☐ | — (always on) | ☐ | ☐ |
| **Crew pay and roster-note privacy** (security fix) | #62 | — | Migration 0b | ☐ | ☐ | — (always on) | ☐ | ☐ |
| Finance and pay access screens | #64 | `access_admin` | 0 + 0b | ☐ | ☐ | ☐ | ☐ | ☐ |
| Pay transparency | #52 | `pay_transparency` | — | ☐ | — | ☐ | ☐ | ☐ |
| Show progress tracker | #50 | `show_progress` | — | ☐ | — | ☐ | ☐ | ☐ |
| Planner readiness in the tracker | #50 | `planner_readiness` | `event_readiness()` (not drafted for release) | ☐ | ⛔ | ☐ | ☐ | ☐ |
| Consistency checks; "Add as task" | #53 | `consistency_checks`, `check_tasks` | — | ☐ | — | ☐ | ☐ | ☐ |
| Mobile change approvals | #54 | `change_approvals` | — | ☐ | — | ☐ | ☐ | ☐ |
| Booking protection (warnings) | #60 | `booking_protection` | — | ☐ | — | ☐ | ☐ | ☐ |
| Content security policy | #58 | `MAVS_CSP` | — | ☐ | — | ☐ (report-only first) | ⛔ browser test | ☐ |
| Venue time zones (UI) | #65 | `venue_time_zones` | Stage 1 (required before V1 acceptance) | ☐ | ☐ | ☐ | ☐ | ☐ |
| **Dynamic company branding** | #74 | `company_branding` | Branding migration | ☐ | ☐ | ☐ | ☐ | ☐ |
| Production dashboard (+ production page styling) | #26 + #76 | `production_home` | — | ☐ | — | ☐ | ☐ | ☐ |
| Crew desk (labor provider and labor department) | #29 + #76 | `crew_desk_home` | — | ☐ | — | ☐ | ☐ | ☐ |
| Planner home | #31 + #76 | `planner_home` | — | ☐ | — | ☐ | ☐ | ☐ |
| In-house staff home | #32 + #76 | `staff_home` | — | ☐ | — | ☐ | ☐ | ☐ |
| Office-page guard for in-house technicians (always on, protective) | #32 | — | — | ☐ | — | — | ☐ | ☐ |
| Show notes lost-update guard | #48 | — (code and migration together) | #48 migration, applied **before** the code | ☐ | ☐ | — | ☐ | ☐ |
| Brand colour tokens (`--pri` = #8208C9; visual refinement, not a feature) | #33 | — | — | ☐ | — | — (always on) | ☐ | ☐ |
| Landing page vision sections + new default copy | #44 + #77 | `landing_vision` | — | ☐ | — | ☐ | ☐ | ☐ |
| Node 22.x pin | #78 | — | — | ☐ | — | — | — | — |
| **Venue time zones: database** (stage 1 + reviewed pilot mapping, Denver for Cedar Point Gala) | migration-drafts/1 | — | Stage 1 | — | ☐ | — | ☐ | ☐ |

**Stays off:** billing and Stripe. Not configured; needs separate setup, review and testing (founder direction, item 11).

## Order constraints (enforced in the release steps)
- **#48's migration** (additive) is applied before the code deploy, because the code calls it.
- **Migration 0, then 0b, strictly:** 0b's preflight refuses unless 0 is applied exactly as reviewed. No intermediate state exposes more than today (security packet, section 6; V5 package, section 4).
- **Stage 1** (time zones and the Denver mapping) is required before final V1 acceptance. `venue_time_zones` goes on after it.
- **#64's switch** comes after both are applied. Before that, the screen shows no controls and refuses all changes.
- **`venue_time_zones`** comes after stage 1; **`planner_readiness`** after `event_readiness()`.
- **`company_branding`** works without its migration: company name with MyAVSpace colours, and settings say "available once the database update is applied".
- **`MAVS_CSP`** goes report-only, then enforce, then `offline_showday` (post-V1).
