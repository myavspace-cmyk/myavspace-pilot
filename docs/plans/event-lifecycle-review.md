# Event lifecycle review across account types (release candidate, 2026-12-15)

**Method:**
- read the release tree (#75 plus #76): routes, the `rpc(...)` calls of each stage, and their access checks;
- check the database side with the full-schema suites (finance reads, finance writes, pay, branding);
- **not covered:** a live click-through, which is blocked until end-to-end testing runs (section 3).

**Accounts:**
- **PA:** production admin.
- **PO:** production office staff.
- **LD:** production labor department.
- **IT:** in-house technician.
- **PL:** event planner.
- **LA:** labor company admin.
- **LS:** labor company staff.
- **FR:** booked freelancer.
- **AD:** MyAVSpace administrator.

## 1. Stages
| # | Stage | Route / functions | Who acts | Who sees | Release 1 changes | Gaps / notes |
|---|---|---|---|---|---|---|
| 1 | Brief (quote request) | `/find-av`, `create_brief`, `close_brief` | PL | PL; the production companies asked | #65 adds the venue time zone (off until stage 1) | Stage 1 makes the zone required. The database then refuses an award without a zone, and the UI prompt ships in #65. |
| 2 | Answer the request / quote | `/requests`, `respond_quote_request`, `save_quote` | PA, PO, LD (office) | PL, office | **#62:** IT can't read or write quotes or company-wide requests (404 / refused) | Matches the approved design |
| 3 | Award and approve | `select_quote_request`, `approve_quote`, `approve_quote_rev` | PL | PL, office | — | — |
| 4 | Show workspace | `/events/[id]`, `event_role`, `event_roster` | All parties to the show | Per role | #50 tracker, #53 checks, #74 branding (all off). #62 hides prices from IT. | Rooms (#56) are post-release |
| 5 | Staffing | `create_staffing_request`, `route_staffing`, `split_staffing`, `release_staffing` | PA, LD, LA, LS | Office of each company | #76 crew desk (off) | — |
| 6 | Offers | `send_offer`, `/schedule` | LD / LA send; FR answers | FR (own), coordinators | #52 pay on offers (off), #60 clash warnings (off) | **Stage 2 (post-release):** `expired` and `cancelled` offer statuses, plus the TBD-agreement checkbox |
| 7 | Changes before the show | `request_change`, `propose_change`, `respond_change`, `change_call` | PL asks; office prices; PL approves | PL, office | #54 phone approvals (off). **#62:** price changes are office only. | Cancellation fees pending legal review (#61, post-release) |
| 8 | Gear | `/events/[id]/gear`, `set_gear_line`, `wrap_gear` | Production gear access | Office with gear access | #53 gear checks (off) | — |
| 9 | Show day | `/events/[id]/day`, `record_attendance`, `checkin_scopes` | Leads, FR, IT | Crew of the show | — | Offline copies (#59) are post-release |
| 10 | Hours | `review_hours`, `billable_hours` | FR / IT submit; LD / LA approve | Own hours; coordinators | — | — |
| 11 | Crew invoices and pay | `/invoices`, `create_crew_invoice`, `set_crew_invoice` | FR invoices; LA / LD record payment | FR (own); the labor department; payroll grant holders | **0b:** colleagues' rates and private notes are hidden. Only the labor company records payment. | **Payments are recorded only; no money moves (Stripe off).** |
| 12 | Client billing | `/events/[id]/money`, `/billing`, `save_invoice`, `set_invoice_status` | PA, PO | PL, office | **#62/0:** IT gets 404 and sees no client invoices | Billing off |
| 13 | Labor billing | `/events/[id]/bill`, `create_labor_invoice` | LA | LA, PA | — | — |
| 14 | Wrap and recap | `/events/[id]/wrap`, `/recap`, `show_recap`, `/history` | Office; crew (own notes) | Per role | #48 note guard (separate window) | — |
| 15 | Administration | `/admin/*` | AD | AD | #74: the admin area keeps MyAVSpace branding | — |

## 2. Cross-account findings
1. **Finance exposure (today):**
   - **Before 0:** in-house technicians, labor company accounts and booked freelancers can read client finance through the API. Recorded in #62's disclosure review.
   - **Before 0b:** technicians can read colleagues' pay and roster notes.
   - **Fix and order:** release 1 closes both. Either migration on its own already narrows access, and no intermediate state widens it.
2. **Multi-company accounts:**
   - Each dashboard query is scoped to the current company (tests in #26).
   - Branding falls back to MyAVSpace.
   - A real company switcher is #34 (post-release).
3. **Labor company departments:** after 0b, crew pay and roster notes in a labor company follow the department, the same rule as production companies. Existing staff are backfilled into the labor department, so nobody loses access on day one.
4. **Planner:** sees their own quotes, changes and invoices only. Never sees production costs or crew pay (finance and pay suites).
5. **Freelancer:**
   - sees their own offers, pay, hours and invoices;
   - can't see the client finance activity of shows they staff once 0 is applied;
   - staffing activity stays visible.
6. **Lifecycle holes:**
   - stage 1 (zones);
   - stage 2 (offer statuses and terms);
   - cancellation fees (legal review);
   - payments (Stripe off).
   None blocks the pilot workflow as it runs today; each is in the post-release plan.

## 3. Still to verify live
Every stage above is covered by the E2E run that the V5 release package requires before production deployment (section 2). That run applies the V1 database sequence D1–D5 to the throwaway stack and then runs the suites (lifecycle, access, cross-company, financial privacy, change approvals, warehouse, browser) with every switch off.
- **After deployment:** the founder's per-account walkthrough on production (V5, section 3, step 9).
- **Status:** the read-only digest job is founder-approved and waiting for ChatGPT's review of the exact file; `e2e.yml` is waiting for its own activation approval.
