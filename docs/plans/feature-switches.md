# Feature switches (temporary, code-level)

Every new feature ships disabled. Until the admin feature-management system can hold these switches (see Consolidation below), they are code-level: a feature is on only when the deployment's `MAVS_FEATURES` environment variable lists its key, comma-separated. The code is in `src/lib/flags.ts` (`featureOn(key)`, read at request time). There is no database change and no default-on.

Accepted by the project director as a temporary implementation (#12, 2026-12-14).

## Switches

| Key | PR | Purpose | What it gates | Always on (not gated) | Depends on |
|---|---|---|---|---|---|
| `show_progress` | #50 | Show progress tracker: stage, next action and owner, readiness, billing | The tracker panel and its extra reads (invoices, change requests) on the show page | — | — |
| `consistency_checks` | #53 (stacked on #50) | Labor and gear checks: department mismatches, empty lists, dates, minimum calls | The checks panel and the labor company's `labor_bill_rates` read | — | #50 code merged (shares the page block); the switch works without `show_progress` |
| `pay_transparency` | #52 | Pay rate and per-call estimate on the freelancer home | Pay lines and the estimate note on the freelancer home | Fixes to the Schedule and show page: no "$0" for hidden or missing pay; "—" when no rates; estimate caveat | — |
| `change_approvals` | #54 | Phone-first approvals page for planners | `/approvals` (404 when off), its action, and the home "Review change" link target | Fix: the show page's Change requests box shows an error instead of "No change requests yet" when reads fail | — |
| `room_details` | #56 | Rooms panel: crew by room from existing position data | The rooms panel on the show page | — | — |
| `booking_protection` | #60 | Freelancer clash warnings before answering an offer; "not booked until you confirm"; offer age | The warnings on the freelancer home and schedule, and the availability read | — | — |
| `change_reconciliation` | #61 | Change-order revision diff; crew-hours reconciliation; production costs and labor-invoice comparison (production admins and labor coordinators); crew pay vs billed (labor company admins) | The diff, the hours panel, the costs panel on the money page, the crew-pay panel on the labor bill page, and their reads | — | #54 code (stacked) |
| `gear_reconciliation` | #61 | Gear list vs approved scope: re-approved quantities, removed scope, credit lines, crew lines, approved changes with no sections | The check panel on the gear page and its reads (approved quote, approved changes, positions) | — | — |
| `planner_readiness` | #50 | Planner gear readiness (counts only) in the tracker | The `event_readiness()` call; while that function doesn't exist the planner view is unchanged | — | `show_progress`; proposed `event_readiness()` (review package) |
| `check_tasks` | #53 | "Add as task" on labor and gear checks (existing `save_task`) | The button and its server action (refused when off) | Wrap verification is part of `consistency_checks` | `consistency_checks` |
| `offline_showday` | #59 | Offline show-day copies (phase 1, read-only) | The `/api/offline/*` endpoints (404 when off) and the "Save for offline" buttons. **Also requires `MAVS_CSP=enforce`**: either missing means off. | Device cleanup: when off, every page purges any offline data, shell caches and worker from the device | #58 enforced |
| `access_admin` | #64 (stacked on #62) | Finance and pay access screens: grant and revoke with reasons, change history | `/team/access` (404 when off) and its Team link and actions | — | Migrations 0 and 0b applied |
| `venue_time_zones` | #65 | Venue time zone picker in the planner flow; award asks for a zone first | The picker, the award prompt and their reads | — | Database stage 1 applied |
| `company_branding` | #74 | Company logo, name, slogan and colour for company members; settings for company admins. **Standard feature, not a paid add-on: the switch is a rollout control only.** | The branded header, brand CSS and the Team branding settings | MyAVSpace branding for freelancers, multi-company members and the MAVS Admin area; watermark only on Home; semantic colours | Its migration for logos and settings (without it: company name with MyAVSpace colours) |
| `production_home` | #26 via #76 | Production office dashboard; production page styling (`pd`) | The production home and `<main class="pd">` | Office-only pages refuse in-house technicians (protective) | — |
| `crew_desk_home` | #29 via #76 | Crew desk for labor providers and the production labor department | That home | — | — |
| `planner_home` | #31 via #76 | Planner home | That home | — | — |
| `staff_home` | #32 via #76 | In-house technician home (own bookings) | That home | — | — |

The same `src/lib/flags.ts` is in each PR. The files are identical, so they merge cleanly whatever the order. When a new key is added, the union of keys is kept.

## Activation procedure (per switch)
1. The PR is merged after code-owner review. CI is green and the feature-specific checks are done (for example layout QA, E2E where it exists).
2. The owner approves turning the switch on: on #12, name the key and the environment (Preview first, then Production).
3. Set `MAVS_FEATURES` on Vercel for that environment, keeping the keys that are already on. This is a configuration change, so redeploy or promote the same build.
4. Verify signed in as each affected role (the audiences are in each PR). Record the result on #12.

**Turning a switch off:** remove the key from `MAVS_FEATURES` and redeploy. No data changes are involved; all of these features are read-only or use existing RPCs.

**Who can change it:** only people with Vercel project access. Changing it needs owner approval, the same as any production configuration change.

## Consolidation into the admin feature-management system (planned)
The platform already has `feature_flags` (status, emergency off, rollout %, plans, markets, allow and block lists) with a route gate (`feature_gate`, `feature_enabled`) and an admin editor. The code switches move there when the following is approved:
1. **Migration (needs DB approval):** insert one `feature_flags` row per key with `status = 'off'`. Keys that are on in `MAVS_FEATURES` at that time get `status = 'on'`.
2. **Code:** `featureOn(key)` becomes a server-side call to `feature_enabled(key, auth.uid())`, cached per request. Panels on the show page need this because the route gate only covers whole routes. `/approvals` also gets `routes = ['/approvals']` so the proxy gate covers it.
3. Remove `MAVS_FEATURES` once every key exists in `feature_flags`.
4. **Benefits:** per-role, per-plan and percentage rollouts, emergency off and an audit trail, all from the admin console with no redeploy.

Until then, `MAVS_FEATURES` is the only on/off control. The admin console does not show these features.
