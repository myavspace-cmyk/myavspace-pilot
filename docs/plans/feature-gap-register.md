# MyAVSpace Master Feature & Competitive Gap Register

Status: **planning document only, prepared for independent review and adoption as the permanent product planning reference.** Nothing here is approved for build, and it doesn't change any current engineering phase. It was checked against `main` (`7289080`) and the pilot's feature flags on 2026-12-13.

## Classification

| Class | Meaning | Evidence needed |
|---|---|---|
| **Built and verified** | Works in the pilot today | A server action or database function, its feature flag on, and tests |
| **Built but incomplete** | Works today, but a key part of the competitive promise is missing | As above, with the missing part named |
| **In development** | An open PR exists; ships disabled | PR number |
| **Planned, not started** | Agreed direction, no code yet | A plan document or Issue #12 entry |
| **Missing** | Competitors offer it or users will expect it; no plan yet | — |
| **Future expansion** | Long-term vision (as on the landing page's "The Future We Are Building") | — |

Pilot flags on 2026-12-13: ads, bulletin, classes, evaluations, find_av, gigs, jobs, quiz, rentals, suggestions, warehouse. All are `on` at 100%. Billing is off in the pilot, and there is no payment provider in the code.

## Core platform

| Feature | Class | Evidence or gap |
|---|---|---|
| Sign-up: new company (planner, production, labor), join a company, freelancer | Built and verified | `signup/page.tsx` and `submit_signup`. Registration can be paused or limited per type |
| Company roles: Labor and Warehouse departments, in-house crew | Built and verified | `team/page.tsx` (`setDepartment`, `setInHouse`) |
| Shows: briefs, quotes, approvals | Built and verified | `events/[id]/actions.ts` and `money/actions.ts` |
| Staffing: requests by position, offers, confirmations | Built and verified | `gigs/actions.ts`; offers on the show |
| Gear lists, kits, warehouse inventory, shortages, wrap check-in | Built and verified | `events/[id]/gear`, `warehouse`, `events/[id]/wrap` |
| Rentals between production companies | Built and verified | `rentals/actions.ts`, `set_org_rentals` (production admins only) |
| Schedules, call changes, day-of page, printable sign-in sheet | Built and verified | `calendar/actions.ts`, `events/[id]/day`, `events/[id]/sheet` |
| Hours review, crew, labor and planner invoices (recorded only) | Built but incomplete | `reviewHours`, `invoices/actions.ts`; **no payments** |
| Shared show files | Built and verified | `uploadFile` (`events/[id]/actions.ts`) |
| Landing page editor with draft, preview, publish and restore | Built but incomplete | Vision sections and section order aren't editable yet; plan in #45 |
| Workspace switching, room run of show, floor plans, company accent colours, explicit planning company on quotes | In development | #34, #35, #36, #38, #39 (all ship off) |
| Local integration test workflow | In development (inactive) | #37 |

## Competitive differentiators

Summary:

| # | Differentiator | Class | Priority |
|---|---|---|---|
| 1 | Freelancer-first booking protections | Built but incomplete | P1 (Track C) |
| 2 | Portable professional identity | Built but incomplete | P2 (Track C) |
| 3 | Offline show-site operations | Built but incomplete → Future (design approved; security review pending) | P2 phase 1 after CSP; P3 phase 2 |
| 4 | Live change orders | Built but incomplete | P2 (Track C) |
| 5 | Connected labor and equipment | Built but incomplete | P3 (Track C) |
| 6 | Financial connectivity | Missing → Future (payments disabled) | Decision only (Track D) |
| 7 | Industry-wide communication | Built but incomplete | P2 (Track C) |
| 8 | Simplified onboarding and integrations | Built but incomplete | P1 for CSV and calendar (Track A/C) |
| 9 | Venue intelligence | Future expansion | P4 (Track D) |
| 10 | Education and career development | Built and verified (core) | P3 (Track C) |
| 11 | Emergency crew replacement | Built but incomplete | P1 (Track C) |
| 12 | Business-to-business marketplace | Built but incomplete | P3 (Track D) |
| 13 | Safety and compliance | Missing | P1 for expiry alerts, P2 for the rest (Track C) |
| 14 | AI production assistance | Future expansion | P4 (Track D, after review) |
| 15 | Industry intelligence | Future expansion | P4 (Track D) |

Priority key:
- **P1:** next after Release A, small and builds on existing data.
- **P2:** next quarter.
- **P3:** needs design or dependencies first.
- **P4:** research first.
- **Decision only:** no build until a founder decision.

### 1. Freelancer-first booking protections
- **Class:** Built but incomplete
- **Industry problem:** Freelancers accept work without knowing the rate, and they lose income to late cancellations and slow payment.
- **Target accounts:** Freelancers, labor providers, production companies
- **Existing implementation:** Booking offers with position, date and call time; replacement offers; day and hourly rates on profiles (`pro/actions.ts`); offers on gigs (`gigs/actions.ts`).
- **Missing requirements:** Rate on every offer; cancellation terms and kill fee shown before acceptance; a record of on-time payment per company.
- **Approved (2026-12-15, #12 7722109781):**
  - TBD calls with explicit agreement;
  - venue time zones from a verified mapping (Denver show found; no default);
  - `btree_gist` and the `pg_cron` cleanup approved as architecture only (`pg_cron` is already installed on the pilot; `btree_gist` needs installation approval).
- **Status (2026-12-15):** #60 built (freelancer clash warnings, DST-safe, disabled). **Product design approved** (expiry defaults, conflicts block, no override, platform and company cancellation policies, accepted terms preserved). DB design: `booking-protection-proposal.md`.
  - Time handling is defined: gap times refused at entry; ambiguous times conservative; unknown time = whole local day.
  - Isolated DB tests are written (#49 `booking-protection.e2e.mjs`, skipped until the schema exists).
  - **Enforcement draft (2026-12-15):** exclusion-constraint spans, serialized accepts, server-side expiry and an `expire_offers` sweep (`pg_cron` recommended). Verified locally with concurrent sessions.
  - **Fee percentages: pending legal review and separate approval.**
- **Technical dependencies:** Offers table (rate and terms columns would need a reviewed migration); notifications.
- **Security and privacy:** Rates are visible only to the parties to the offer; payment-record data must not identify individuals publicly.
- **Estimated complexity:** Medium
- **Acceptance criteria:** An offer can't be sent without a rate; the freelancer sees the rate and terms before accepting; changing the terms after acceptance requires the freelancer's consent; tests cover each.
- **Recommended priority:** P1 (Track C)

### 2. Portable professional identity
- **Class:** Built but incomplete
- **Industry problem:** Credentials and show history are scattered across companies, and crew re-prove themselves every time.
- **Target accounts:** Freelancers, in-house staff, labor providers
- **Existing implementation:** `/pro` public profiles, skills and positions, quiz badges, evaluations, certification uploads (`cert-docs`).
- **Missing requirements:** Verification of credentials (who verified, when, expiry); a history that follows the person across companies.
- **Status (2026-12-15):** Proposal ([profiles-proposal.md](profiles-proposal.md)), not applied:
  - opt-in verified work history, consented references, and expiring, revocable share links;
  - link-scoped QR codes and PDFs, and a generated résumé (QR, public PDF and uploaded résumé already exist);
  - non-disclosure rules for confidential events, clients, rates and internal records, plus a proposed `events.confidential` flag;
  - **Confidential events (approved):** per-company restrictions, each lifted only by its own company with a reason; offline copies off by default; disclosure paths audited (draft verified locally). Finding: `open_gigs()` shows event names and venues to all signed-in freelancers, so it must redact confidential shows.
- **Technical dependencies:** Verifier roles; credential expiry jobs; possibly a third-party verification provider.
- **Security and privacy:** Certificates are personal data: owner-controlled visibility, no public download, audit of verifier actions.
- **Estimated complexity:** Medium–High
- **Acceptance criteria:** A credential shows its verified or unverified state and expiry; the owner chooses visibility; expired credentials are flagged.
- **Recommended priority:** P2 (Track C)

### 3. Offline show-site operations
- **Class:** Built but incomplete → Future (design approved for product; security review pending)
- **Industry problem:** Venues have poor connectivity, and crews lose access to schedules and sign-in at the worst moment.
- **Target accounts:** Crew, in-house staff, production companies, labor departments
- **Existing implementation:** Day-of page, printable sign-in sheets, and the audited paper sign-in path (`correct_attendance` with `p_paper`).
- **Design:** PR #57, [`offline-show-day-security.md`](offline-show-day-security.md).
- **Owner decisions (2026-12-15, #12 comment 7718997804):**
  - crew phone numbers offline only for authorized coordinators and production leads, scoped to their assigned crew, 24 hours maximum;
  - snapshots expire 12 hours after the show day, 48 hours maximum after download;
  - offline check-in and check-out to be developed later, keeping the paper backup.
- **Phase 1 (read-only):** encrypted per-user snapshot of today and tomorrow, built server-side with the same RPCs and RLS; no pay; wiped on sign-out, account switch or revocation; "as of" banner; switch `offline_showday` (off).
- **Phase 2 (later, separate security review):** offline check-in and check-out queue with conflict-safe sync; paper backup retained.
- **Technical dependencies:** content security policy, report-only first, then enforced (prerequisite for activation); service worker scoped to `/offline/`; `no-store` on authenticated routes; the #49 E2E suite for the field and expiry tests.
- **Security and privacy:**
  - data minimized by role;
  - non-extractable encryption key;
  - snapshot endpoint rate-limited and audited, including whether phone numbers were included;
  - residual risks stated (an unlocked device until expiry; no revocation while a device stays offline).
- **Estimated complexity:** High (phase 2 especially)
- **Acceptance criteria:**
  - **Phase 1:** with the network off, a crew member opens today's calls and a coordinator or lead opens their crew list with phone numbers, each with the "as of" time; expired data never shows; nothing stays after sign-out.
  - **Phase 2:** an offline check-in syncs exactly once, and conflicts are resolved visibly.
- **Implementation status (2026-12-15):** **built, disabled, not activated.**
  - **#57:** security design with the owner's decisions.
  - **#59:** server endpoints, the encrypted device store, the static offline page, the service worker, cleanup, and "Save for offline" on Show Day, the freelancer home, the schedule and the staff home.
  - **#49:** browser E2E suite (`offline.browser.e2e.mjs`).
  - Unit and integration tests: 56, passing in CI.
- **Remaining verification before activation:**
  1. CSP report-only browser test (#58, blocked on browser access), then enforcement.
  2. #49 isolated pipeline approved and run, both phases (on and shutdown), with Chromium/Android and WebKit/iOS emulation.
  3. Real-device check: Android Chrome and iPhone Safari (add to home screen, offline open, iOS 7-day storage eviction).
  4. Security review of #57/#59, using `docs/plans/offline-engineering-review.md` (#59): six areas, with controls, test evidence and residual risk.
  5. Owner activation decision.
- **Activation gates:** CSP enforced; security review passed; build reviewed; separate owner authorization.
- **Recommended priority:** P2 for phase 1 (after CSP); P3 for phase 2.

### 4. Live change orders
- **Class:** Built but incomplete
- **Industry problem:** Last-minute scope changes go undocumented and unbilled.
- **Target accounts:** Planners, production companies
- **Existing implementation:** `requestChange`, `proposeChange`, `respondChange`, `addChangePosition` on the show.
- **Missing requirements:** Pricing a change on site; client sign-off on a phone; automatic update to crew, gear and invoice.
- **Technical dependencies:** Quotes and money model; notifications; #35 run of show.
- **Security and privacy:** Sign-off must be attributable (who, when); only the planner side can approve.
- **Estimated complexity:** Medium–High
- **Acceptance criteria:** A proposed change with a price can be approved on a phone in two taps; the approval is recorded and the quote is updated.
- **Recommended priority:** P2 (Track C)

### 5. Connected labor and equipment
- **Class:** Built but incomplete
- **Industry problem:** Labor, gear and production plans drift apart when the show changes.
- **Target accounts:** Production companies, labor departments, warehouse teams
- **Existing implementation:** Staffing, gear lists, kits, shortages and schedules on the same show.
- **Missing requirements:** Changes to rooms and times flow to crew calls and gear lists, with a review step.
- **Technical dependencies:** #35 (rooms and run of show), #36 (floor plans); gear and staffing tables.
- **Security and privacy:** Each department sees only its own data (existing RLS).
- **Estimated complexity:** High
- **Acceptance criteria:** Moving a session's time produces suggested crew-call and gear changes that a coordinator accepts or rejects.
- **Rooms/ROS (approved collaborative permissions, decisions 7718965236 and 7722109781 #5):** planner-owned agenda; production technical items and cues; crew and labor by room and department; configurable advance access. Verified locally. My earlier contrary recommendation is withdrawn.
- **Status (2026-12-15, later):** the 7 app-side items from the connected-operations audit are built, all disabled.
  - **#61 `gear_reconciliation`:** gear list vs approved scope.
  - **#61 `change_reconciliation`:** production costs, labor-invoice comparison and crew pay vs billed.
  - **#50 `planner_readiness`:** counts-only gear readiness; needs the proposed `event_readiness()`.
  - **#53:** wrap verification, and checks → tasks (`check_tasks`).
  - **DB review:** [db-architecture-review-package.md](db-architecture-review-package.md).
- **Recommended priority:** P3 (Track C)

### 6. Financial connectivity
- **Class:** Missing → Future (payments disabled)
- **Industry problem:** Invoices and payments are disconnected from the work, and crew wait to be paid.
- **Target accounts:** All account types
- **Existing implementation:** Invoices and approved hours are recorded; billing is off in the pilot; no payment provider in the code.
- **Missing requirements:** **A financial architecture and provider decision first** (no Stripe, Adyen or other provider until that is approved); then payments, payouts and accounting export.
- **Technical dependencies:** Provider choice, compliance, tax, payout identity checks.
- **Security and privacy:** Highest sensitivity: no card or bank data in our database; provider-hosted flows only; separate security review.
- **Estimated complexity:** High
- **Acceptance criteria:** Deferred until a financial architecture is approved. No live transactions, commitments or payouts before then.
- **Duplicate-charge audit (2026-12-15):**
  - Labor invoices can bill a shift twice under concurrent sends (reproduced locally); fix F1.
  - Client invoices have no cap and no single-final rule; fix F2.
  - Rentals are safe in the RPC; index F3.
  - Append-only adjustment history: F4.
  - **Full-schema verification (2026-12-15):** all seven migration stages are executable SQL, applied in order on the complete application schema (68 repo migrations, fingerprint-matched to the pilot) and tested as each role; see `migration-drafts/README.md`. Today's database lets in-house techs send client quotes and invoices, mark invoices paid, price changes and answer quote requests by calling it directly; migration 0 refuses all of it.
  - **Financial privacy (approved, migration 0):** in-house techs could read and write client financials. Fixed in draft PR #62 (app gates, fail closed) plus `financial-privacy.draft.sql`; verified with 8 accounts, including dual-role.
  - **Deposits, installments, credits and corrections:** `check_client_invoice` verified locally across 20 scenarios; isolated tests in #49.
- **Status (2026-12-15):** #61 reconciliation design: four ledgers (client revenue, production costs, labor invoices, technician compensation), each visible only to its owner. It separates technician-approved worked hours from client-approved billable hours, and handles partial coverage without double billing. Read-only; no payments.
- **Crew compensation privacy (found 2026-12-14):** crew default rates and private roster notes are readable by every company member (direct table plus `labor_crew()`). **Approved (7723731707)** and built as migration 0b in #62: payroll access is a separate permission; technicians see their own pay; notes are for coordinators only. Pilot: no historical disclosure. Not applied. Admin grant screens: draft #64, off by default. **One rule for production and labor companies** (labor department, backfill keeps today's access); concurrency verified.
- **Recommended priority:** Decision only (Track D)

### 7. Industry-wide communication
- **Class:** Built but incomplete
- **Industry problem:** Show communication is spread across texts, email and calls.
- **Target accounts:** All account types
- **Existing implementation:** Platform messages from MAVS Admin, notifications, bulletin, show-level updates.
- **Missing requirements:** Direct and cross-company messaging, and threads per show.
- **Technical dependencies:** Messaging tables and moderation; notification preferences.
- **Security and privacy:** Message privacy, retention, abuse reporting, and admin access rules.
- **Estimated complexity:** Medium–High
- **Acceptance criteria:** Two companies on a show can message in a show thread; messages are visible only to participants; reports reach an admin.
- **Recommended priority:** P2 (Track C)

### 8. Simplified onboarding and integrations
- **Class:** Built but incomplete
- **Industry problem:** Joining a new platform takes too long, and data lives in other tools.
- **Target accounts:** All account types
- **Existing implementation:** Three-path sign-up; joining a company with admin confirmation; Integrations status page.
- **Missing requirements:** Calendar sync and export; CSV import for crew and gear; accounting and payroll connectors (after #6).
- **Technical dependencies:** Import validation; OAuth for calendar providers.
- **Security and privacy:** OAuth tokens stored securely; imports scoped to the importer's company.
- **Estimated complexity:** Medium
- **Acceptance criteria:** A company can import its crew list from CSV with a preview and error report; a crew member can subscribe to their schedule in a calendar app.
- **Recommended priority:** P1 for CSV and calendar (Track A/C)

### 9. Venue intelligence
- **Class:** Future expansion
- **Industry problem:** Every crew rediscovers dock, power and rigging details for each venue.
- **Target accounts:** Production companies, labor providers, planners
- **Existing implementation:** A "Venues" category on the landing page (no link).
- **Missing requirements:** Venue records, shared notes, and site photos and documents.
- **Technical dependencies:** New tables (reviewed migration); moderation.
- **Security and privacy:** Venue-provided documents may be confidential; visibility rules per contributor.
- **Estimated complexity:** Medium
- **Acceptance criteria:** A production company can attach a venue to a show and see shared dock, power and rigging notes.
- **Recommended priority:** P4 (Track D)

### 10. Education and career development
- **Class:** Built and verified (core)
- **Industry problem:** Crew lack clear paths to grow skills and get better work.
- **Target accounts:** Freelancers, in-house staff
- **Existing implementation:** Classes, quizzes and badges, evaluations, jobs (flags on).
- **Missing requirements:** Learning paths tied to positions; credentials that count toward eligibility for work.
- **Technical dependencies:** #2 (identity); content authoring.
- **Security and privacy:** Evaluation data is visible only to the person and the evaluating company.
- **Estimated complexity:** Medium
- **Acceptance criteria:** A learning path shows progress and unlocks a badge recognised on offers.
- **Recommended priority:** P3 (Track C)

### 11. Emergency crew replacement
- **Class:** Built but incomplete
- **Industry problem:** No-shows and last-minute dropouts leave shows short-staffed.
- **Target accounts:** Production companies, labor departments, labor providers, freelancers
- **Existing implementation:** "Send replacement offer" when a crew member is unavailable.
- **Missing requirements:** An urgent broadcast to qualified, available crew; first-to-accept rules; on-call lists.
- **Technical dependencies:** Availability and positions data; notifications (push or SMS).
- **Security and privacy:** Broadcasts must not expose crew contact details; rate limits.
- **Estimated complexity:** Medium
- **Acceptance criteria:** A coordinator sends an urgent request to qualified, available crew; the first acceptance fills the slot and others are told it's filled.
- **Recommended priority:** P1 (Track C)

### 12. Business-to-business marketplace
- **Class:** Built but incomplete
- **Industry problem:** Companies can't easily find and trust partners outside their network.
- **Target accounts:** Production companies, labor providers, rental partners, planners
- **Existing implementation:** AV company directory (`find-av`), rentals between companies, gigs.
- **Missing requirements:** Service and transport listings; cross-company requests; reviews.
- **Technical dependencies:** #6 for any paid transactions; moderation.
- **Security and privacy:** Reviews need fraud and abuse controls; no transactions until #6.
- **Estimated complexity:** High
- **Acceptance criteria:** A company can list a service and receive requests; reviews come only from completed work.
- **Recommended priority:** P3 (Track D)

### 13. Safety and compliance
- **Class:** Missing
- **Industry problem:** Safety briefings, incidents and certificate expiry are tracked on paper or not at all.
- **Target accounts:** Production companies, labor providers, crew
- **Existing implementation:** Certification uploads only.
- **Missing requirements:** Safety briefings with acknowledgement; incident reports; certificate expiry alerts; insurance documents.
- **Technical dependencies:** #2 (credentials); show and crew data.
- **Security and privacy:** Incident data is sensitive: restricted access and retention rules.
- **Estimated complexity:** Medium
- **Acceptance criteria:** Crew acknowledge a show's safety briefing before check-in; expiring certificates alert the person and their company.
- **Recommended priority:** P1 for expiry alerts, P2 for the rest (Track C)

### 14. AI production assistance
- **Class:** Future expansion
- **Industry problem:** Turning a brief into gear, crew and schedule plans is slow and expert-dependent.
- **Target accounts:** Planners, production companies
- **Existing implementation:** None (no AI in the product).
- **Missing requirements:** Brief → draft plan, always reviewed by a person.
- **Technical dependencies:** AI provider choice; usage limits; cost controls.
- **Security and privacy:** Client briefs may be confidential: a data-handling review, no training on customer data, opt-in only.
- **Estimated complexity:** High
- **Acceptance criteria:** A coordinator can generate a draft gear and crew list from a brief, edit it, and nothing is saved without confirmation.
- **Recommended priority:** P4 (Track D, after review)

### 15. Industry intelligence
- **Class:** Future expansion
- **Industry problem:** Companies price and plan without market data.
- **Target accounts:** Production companies, labor providers, planners
- **Existing implementation:** Admin reports only.
- **Missing requirements:** Anonymised demand, rate and trend insight.
- **Technical dependencies:** Enough data volume; aggregation jobs.
- **Security and privacy:** Strict anonymisation and minimum group sizes; no company-identifiable data.
- **Estimated complexity:** High
- **Acceptance criteria:** Reports show only aggregates above a minimum group size; no individual rates are inferable.
- **Recommended priority:** P4 (Track D)

## Requirements transferred from source documents (2026-12-14)
#17 (research) and #28 (design proposals) are kept as **historical sources**. Their outstanding requirements now live here, and each one links back to its source.

| Requirement | Source | Status today | Register link |
|---|---|---|---|
| Compare responses from several labor companies on one staffing request | #17 lead 1 | Routing to one company exists (phase 1c); bidding doesn't | New item, Track C, P2 |
| Open positions shown on the crew schedule | #17 lead 2 | Planned | Track A backlog |
| Planner cost view: quote vs billed vs change orders (never showing labor pay or labor invoices) | #17 lead 3 | Partial (quotes, invoices, changes exist separately) | #4 Live change orders, #6 |
| Opt-in calendar feed (.ics), with a secret URL that can be revoked | #17 lead 4, integrations P1 | Missing | #8, P1 |
| Hours signed off by every party | #17 lead 5 | Partial (`review_hours` by labor) | #1, P2 |
| Accounting CSV export for companies | #17 lead 6, integrations P2 | Partial | #8 / #6 |
| Two-way Google Calendar, Outlook, file pickers, Monday.com, SMS | #17 integrations P2–P3 | Missing | #8 / #7, only when pilot users ask |
| Payments (Stripe Connect) | #17 §5.4 | Disabled | #6. **Owner decision; no provider until a financial architecture is approved** |
| Worker classification, 1099 thresholds, SMS consent (TCPA), location data, background checks, Google data policy, no competitor data | #17 §7 | Legal and compliance notes | Constraints on #2, #3, #7, #8, #13. **Counsel review before building** |
| Common safeguards for new features: ship disabled, approval gates, `security definer` standards, isolated migration dry-run, tests, non-destructive rollback | #28 `00-common-safeguards.md` | Applied to #34–#39 | **Standing engineering standard** for every new database feature |
| Room run of show, floor plans, workspace switching, branding overrides | #28 proposals 1–4 | Built in #35, #36, #34 and #38 (ship off) | Track B and C (advanced stack) |

## Development tracks

These four tracks organise planning. They don't replace the existing engineering phases. **Track A is the immediate priority.**

| Track | Scope | Current items |
|---|---|---|
| **A: Core platform stabilization** | Release A, fixes, tests, performance, admin tooling | Release A chain #25 → #26 → #29 → #31 → #32 → #33; CSV import and calendar export (#8) |
| **B: Brand and public experience** | Landing page, branding, typography, public profiles | #44 (landing vision), #45 (full landing editor, after review), #38 and #34 (branding and workspaces, ship off) |
| **C: Competitive advantage** | Differentiators 1–5, 7, 10, 11, 13 | P1 first: rate on every offer, emergency replacement broadcast, certificate expiry alerts |
| **D: Business and ecosystem expansion** | Differentiators 6, 9, 12, 14, 15 | Financial architecture decision first; research for the rest |

## Payments and financial services (standing rule)

- Payment processing stays **disabled**.
- No provider (Stripe, Adyen or other) is integrated until a separate financial architecture and provider decision is approved.
- There are no live transactions, financial commitments or payouts.
## Audit before the next cycle (2026-12-15)
What already exists for booking protection, change orders, professional profiles and connected operations, where the gaps are, and what can be done without database changes: [audit-2026-12-15.md](audit-2026-12-15.md).

## Feature switches
New features ship disabled behind temporary code-level switches (`MAVS_FEATURES`). Purpose, dependencies, activation procedure and the plan to move them into the admin feature-management system: [feature-switches.md](feature-switches.md).

## Rules for keeping this register

- An item moves to **Built and verified** only with a server action or database function, its flag on, and a test. A page existing is not enough.
- The landing page may describe only Built items as "Today". Everything else stays "Next" or in the future section (enforced by `tests/unit/landing.render.test.mjs`).
- Update the register when a PR merges or a flag changes, and note it on Issue #12.
