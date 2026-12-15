# Stabilization audit and acceptance test plan (2026-12-14)

No unrelated features. Findings only; nothing has been closed, merged or deployed.

## 1. PR dependency map (open PRs)
**Release queue, in order:**

| Order | PR | Depends on | Status |
|---|---|---|---|
| 1 | **#62** financial privacy: migrations 0 + 0b, app gates, [release package](financial-security-release.md) in #62 | main | Security; next for independent review |
| 1a | **#64** finance and pay access screens (off) | #62 | Merge after #62; switch on after 0 and 0b are applied |
| — | **#65** venue time zones in the planner flow (off) | main | Switch on only after database stage 1 |
| — | **#74** company branding (off, `company_branding`) | main | Code safe without its migration; migration awaits independent security review ([pilot-release-package.md](pilot-release-package.md)) |
| 2 | **#55** migration history (72 files = production) | main | Must merge before any stage becomes a migration file |
| 3 | **#46** register, roadmap, migration drafts 1–6 | main | Docs |
| 4 | **#49** E2E pipeline | main | Inactive: needs 7 image digests plus activation approval |

**Stacks (each merges only after the PR below it):**
- #50 show progress ← #53 consistency checks ← #56 rooms
- #54 mobile change approvals ← #61 reconciliation, which must rebase onto #62 once #62 ships

**Evidence only, do not merge:**
- **#63:** #61 + #62 integration, still at `6d5b282`, before this round's #62 docs.
- **#40:** release candidate 1, stale.

**Independent, all on main and disabled:**
- #48 show notes (includes a migration);
- #52 pay transparency;
- #57 and #59 offline show-day;
- #58 CSP;
- #60 booking protection (its database part is superseded by stage 2).

**Older stacked branches (#29 → #39) and proposals (#24, #28, #44, #45, #17):** not part of this stabilization.

## 2. Duplicated functionality: needs an owner decision to supersede (nothing closed)
| Older | Newer, approved path | Overlap |
|---|---|---|
| #35 room run of show, #36 floor plans (stacked, ship off) | #56 + stage 5 (approved decision 5) | Two room/run-of-show models |
| #37 integration CI (inactive) | #49 E2E pipeline (inactive, hardened) | Two Supabase CI workflows on the same image list |
| #60's booking database proposal | Stage 2 `2-booking.sql` | #60's app warnings still apply; its SQL is superseded |
| `finance-integrity.draft.sql`, `confidential-events.draft.sql`, `gear-drafting-fix.draft.sql`, `db-review-additions.draft.sql` | `migration-drafts/3`, `4` and `6` | Earlier drafts kept for history; the stage files are authoritative |
| #40 release candidate | #63 integration preview | Both are integration checks |

## 3. Broken links, permission patterns, incomplete workflows
- **Links:**
  - Every literal and templated link, redirect and form action in `src/` was checked against the 107 page and route handlers: **0 broken.**
  - Public assets that the landing page references exist.
- **Permission pattern:**
  - Every server action writes through a SECURITY DEFINER RPC, except one: the event-file metadata insert. It is guarded by the `files_insert` RLS policy, which requires uploader = self and the role planner, production or labor. Consistent.
  - **Inconsistent finding:** crew pay rates and private roster notes are readable by every company member. This is separate from client finance; draft in #62 is `crew-compensation-privacy.draft.sql` (owner decision needed).
- **Incomplete workflows once stages are approved:**
  - **Stage 1:** a planner zone picker is needed, plus a "set the venue time zone" prompt before awarding. The database refuses to award a brief without a zone; until the UI ships, the error says so.
  - **Stage 2:** offer statuses `expired` and `cancelled` need labels in the offer lists, plus the TBD-agreement checkbox.
  - **Stage 6:** UI for share links and references.
- **Admin screens for finance and payroll grants:** built in draft #64 (off by default), stacked on #62.
- **#61:** cancellation fees stay pending legal review (payments disabled; no fee is ever charged).

## 4. Account-by-account acceptance test plan
Run on the throwaway stack (#49) with fictional seed accounts, then repeated by the founder on the pilot test accounts. Each line is one pass/fail check. "Refused" means refused both in the UI and through a direct API call (#49 `financial-privacy` and `cross-company` suites).

| Account | Must work | Must be refused or hidden |
|---|---|---|
| **Production admin** | Quote, invoice, mark paid, propose a change; grant or revoke a tech's read-only finance access, with a reason; see the access log; see crew rates | Another company's shows and finance |
| **In-house tech** | Their schedule, gear, run of show for assigned rooms, check-in; **their own pay** (booking pay, their invoices, their roster rate) | Money page (404); quote, invoice and change prices; finance activity; quote-request answers; finance tasks and notices; **colleagues' pay; private roster notes** |
| **Tech with payroll access** (admin grant, with a reason) | Colleagues' roster rates, in-house booking pay, crew invoices (read only) | Private roster notes; recording payment; granting payroll access to others; other companies' pay |
| **Tech with finance access** | Reads this company's client totals | Every finance write; company-wide quote requests |
| **Tech who is also a rival admin** | Full finance in their own company | Client finance of the company where they are a tech |
| **Labor-department coordinator** | Crew booking, labor invoices, crew rates, private roster notes | Client quotes/invoices unless also office |
| **Event planner** | Create a quote request (with venue time zone after stage 1); award; approve quotes; their own agenda in the run of show; readiness counts | Production costs, crew pay, labor invoices |
| **Tech who is also a planner** | Planner rights in the planner company | Production finance |
| **Labor company admin** | Their assigned rooms and departments; their labor invoices; their crew roster, rates and notes; moving staff in or out of the labor department | Client finance; **finance activity on shows they staff** |
| **Labor company staff outside the labor department** | Booking crew | Crew pay, roster notes, bill rates, recording payment (unless given payroll access: pay only) |
| **Booked freelancer** | Offers (TBD agreement after stage 2), their call times in the venue's zone, their pay, their profile and share links | Client finance; finance activity; other crew's pay |
| **Outsider** | Public profiles and open gigs (confidential titles redacted) | Every event page and API (404 / empty) |
| **Platform admin** | Admin console, reports, audit | — (admin actions audited) |

**Grant lifecycle (admin, #64 screens with `access_admin` on, on the throwaway stack only):**
1. `/team/access` shows only the companies you administer, and never your own row.
2. Granting without a reason is refused.
3. Grant finance to a tech: the tech now sees the money page read-only, and Save is refused.
4. Remove the grant: the tech gets a 404 again.
5. Grant crew pay: the person sees colleagues' rates but not private notes.
6. Change history lists every change with its reason and who made it.
7. A rival company's admin sees nothing and can't change anything.
8. A person who leaves the company loses access.
9. With the switch off, `/team/access` returns 404 and the Team page shows no link.

**Cross-cutting checks for each account:** direct URLs, mobile layout, notifications and emails received, the activity panel, and offline copies disabled on confidential events.
