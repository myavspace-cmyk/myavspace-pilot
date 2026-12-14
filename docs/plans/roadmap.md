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
| #26 | Production company dashboard | 🔍 Awaiting ChatGPT review and SondleyMAVS approval. Head `9f8b200`, CI ✅ 96/96, 456-view layout QA ✅ |
| #29 | Labor department crew desk | ⏳ Queued behind #26. Head `f29426f`, synced, CI ✅ |
| #31 | Event planner home | ⏳ Queued. Head `314fa67`, CI ✅ |
| #32 | Internal staff dashboard | ⏳ Queued. Head `3348421`, CI ✅ |
| #33 | Brand colour tokens | ⏳ Queued (approved for Release A). Head `3f7a397`, CI ✅, contrast AA ✅ |
| #47 / #48 | Atomic show-notes save (data integrity, High) | 📝 Draft PR #48 ready for review. **Needs owner approval for the migration.** Not in Release A. |
| — | Pin Node version (`engines` → 22.x); every build currently runs Node 26 | 📌 To do (one-line PR) |
| — | History page: notes lookup by ID list (URL length beyond roughly 200 past shows; fails safe) | 📌 Backlog |
| — | E2E suite secrets (`PILOT_PW`); Riley's password now differs from the shared one | ❓ Decision: signed-in automation (security approval) or milestone-only runs |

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

## Housekeeping (needs a director or owner decision; nothing closed without approval)
| PR | Note |
|---|---|
| #14 | Old freelancer dashboard draft, superseded by #23 and #25. **Candidate to close.** |
| #17 | Research notes (competitor analysis). Fold into the register, then close? |
| #24 | Coordination bridge v1. **Stays inactive** pending security approval. |
| #28 | Technical proposals rev 2 (docs). Superseded by the built advanced stack? |
| #30 | TOKEN_POLICY into `design/ai-collaboration`. Awaiting review. |
| #37 | Local Supabase integration workflow. **Stays inactive.** |
| #40 | Release candidate (integration check). **Do not merge**; refresh after Release A. |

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
