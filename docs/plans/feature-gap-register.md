# MyAVSpace Master Feature & Competitive Gap Register

Status: **planning document only, for ChatGPT review and founder approval.** Nothing here is approved for build, and it doesn't change any current engineering phase. It was checked against `main` (`7289080`) and the pilot's feature flags on 2026-12-13.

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

| # | Differentiator | Class | What exists | Gap to close |
|---|---|---|---|---|
| 1 | Freelancer-first booking protections | Built but incomplete | Offers with position, date and call time; rates on profile; replacement flow when crew are unavailable | Rate on every offer; cancellation and kill-fee terms; payment-on-time signals |
| 2 | Portable professional identity | Built but incomplete | `/pro` public profile, skills and positions, quiz badges, evaluations, certification uploads (`cert-docs`) | Third-party verification of credentials; profile and history that carry between companies |
| 3 | Offline show-site operations | Built but incomplete → Future | Day-of page and printable sign-in sheets | Offline-capable app (local cache and sync); no plan yet |
| 4 | Live change orders | Built but incomplete | `requestChange`, `proposeChange`, `respondChange`, `addChangePosition` | Pricing a change on site, client sign-off on a phone, updating every team at once |
| 5 | Connected labor and equipment | Built but incomplete | Crew and gear on the same show | Automatic sync when the show changes (calls ↔ gear ↔ rooms); ROS (#35) helps |
| 6 | Financial connectivity | Missing → Future | Invoices recorded; billing off | Payments (Stripe not yet integrated; **founder decision needed**), payouts, accounting export |
| 7 | Industry-wide communication | Built but incomplete | Platform messages from MAVS Admin, notifications, bulletin, show-level updates | Direct and cross-company messaging, show threads |
| 8 | Simplified onboarding and integrations | Built but incomplete | Three-path sign-up, company join with admin confirmation; Integrations status page | Calendar sync and export, accounting and payroll connectors, CSV import for crew and gear |
| 9 | Venue intelligence | Future expansion | "Venues" category on the landing page (no link) | Venue records: docks, power, rigging points, house rules, shared notes |
| 10 | Education and career development | Built and verified (core) | Classes, quizzes, evaluations, jobs (flags on) | Learning paths, credential tracks tied to positions |
| 11 | Emergency crew replacement | Built but incomplete | "Send replacement offer" when a crew member is unavailable | Urgent broadcast to qualified, available crew; auto-fill rules; on-call lists |
| 12 | Business-to-business marketplace | Built but incomplete | AV company directory (`find-av`), rentals between companies, gigs | Listings for services and transport; requests across all companies; reviews |
| 13 | Safety and compliance | Missing | Certification uploads only | Safety briefings and acknowledgements, incident reports, certificate expiry alerts, insurance documents |
| 14 | AI production assistance | Future expansion | None (no AI in the product) | Brief → gear, crew and schedule draft; needs a data-handling review first |
| 15 | Industry intelligence | Future expansion | Admin reports only | Anonymised demand, rate and trend insight; needs a privacy design first |

## Suggested sequencing (for discussion, not approval)

1. **Close "incomplete" gaps that build trust:**
   - rate on every offer (1);
   - certificate expiry alerts (13, partly);
   - emergency broadcast for replacements (11).

   These are small, build on existing tables, and each ships off by default.
2. **Founder decisions before any build:** payments provider (6), messaging scope (7).
3. **Larger programmes:** offline (3), live change orders with client sign-off (4), marketplace (12).
4. **Research first:** venue data (9), AI assistance (14), industry intelligence (15).

## Rules for keeping this register

- An item moves to **Built and verified** only with a server action or database function, its flag on, and a test. A page existing is not enough.
- The landing page may describe only Built items as "Today". Everything else stays "Next" or in the future section (enforced by `tests/unit/landing.render.test.mjs`).
- Update the register when a PR merges or a flag changes, and note it on Issue #12.
