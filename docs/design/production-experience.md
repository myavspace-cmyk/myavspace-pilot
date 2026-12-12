# Production Company Experience: inventory and phase 1

Who this covers: **office staff of a production company** (owners, admins, producers, project managers and the labor department).

The following accounts keep the existing shared home. Their redesign is pending a founder decision.
- **In-house technicians** see only their own bookings, enforced by `is_inhouse_tech`.
- **Dual-role accounts** are on a labor roster and also members of a company.
- **Labor and planner companies.**

## How a production company works, and where it lives in MyAVSpace today

| Production job | Where it is | Data (existing, read through RLS) |
|---|---|---|
| Win work: planner briefs, quote requests, quotes | `/requests`, event page → Quote | `briefs`, `quote_requests` (requested → quoted → selected or not), `quotes` (draft, sent, changes, approved, declined) |
| Upcoming events and production schedule | Home, `/schedule` (Show Schedule), `/events/[id]` | `events` (quoted, sent, approved, staffing, …) |
| Project management: checklists and owners | `/tasks` (Checklists), event Activity | `tasks`, `activity` |
| Staffing requirements and labor coordination | Event page → Staffing (positions, call, hours, headcount, **room**, assignment, skills and certifications), routing to labor departments and providers, offers, gigs | `staffing_requests` (draft → routed → filled), `offers`, `gigs` |
| Internal staff assignments | `/crew` (Staff Roster), in-house techs, event roster | `memberships` (department), `labor_roster`, `event_roster` |
| Equipment inventory and rental requirements | `/events/[id]/gear`, `/warehouse` (inventory, kits, shortages), `/rentals` | `gear_sections`, `gear_lines`, `inventory_items`, `kits`, `warehouse_shortages()`, `rental_requests`/`rental_offers` (shown only when `sees_gear`) |
| Room details | Room per staffing request, and per offer location | `staffing_requests.room`, `offers.location` |
| Floor plans and run of show | **Files** on the event page, plus the printable **Show sheet** (`/events/[id]/sheet`) and **Day-of** view (`/events/[id]/day`) | `event_files` (with sheet date and scope). **There is no structured run-of-show or floor-plan data** |
| Hours, billing, completion | Booked vs worked hours, `/events/[id]/money`, `/bill`, `/wrap`, `/recap`, `/history` | `worked_hours`, invoices, show notes |
| Action-required notifications | Home, `/notifications` | `action_items()`, `notifications` |
| Hiring and skills | `/find`, `/evaluations`, `/jobs`, `/classes` | existing |

## Phase 1 (this PR): production dashboard

These are new UI only. They use the tables listed above with no new queries, tables or RLS changes.
- **At a glance:**
  - action required;
  - shows in the next 14 days;
  - open crew positions;
  - quotes out;
  - new quote requests;
  - gear shortages (only with warehouse access);
  - unread notices.
- **Production schedule:** shows running now or starting within 14 days. Each shows its status, "on site now", and "crew X of Y confirmed". Shortcuts go to the show, gear list, show sheet and day-of view.
- **Staffing needs:** positions still short of crew. Each shows confirmed vs headcount and its stage: "Not routed" (draft) or "With labor" (routed).
- **Clients and quotes:**
  - new quote requests, with the planner and the quote-by date (past due is flagged);
  - quotes waiting on the client or with changes requested, and drafts, in the canonical currency format.
- **Gear and rentals:** shortages from upcoming gear lists, linked to the gear list and to Request rentals. Shown only when the member can see gear.
- **Wrap up:** shows that ended in the last 30 days, with Wrap and Recap links, and a link to History.
- **Errors:** each failed query shows its own error, never an empty state. The platform date comes from `pilot_today()` with a Chicago fallback and a notice.
- **Theme:** company colors (`--pri`) are kept, with no global theme change. Adds 4px corners, Merriweather headings, and a responsive two-column layout that stacks below 1100px.
- **Unchanged:** the shared home for every other role, the ad slot, the welcome message, navigation, permissions and billing.

## Proposed next steps (not started; some need approval)

1. **Production pages restyle:** Requests, Crew, Warehouse, Rentals, Evaluations and the event workspace, using the same tokens. UI only.
2. **Structured run of show and room list:** new tables, so this is a **database change that needs separate approval**. Today these are files and per-request room text.
3. **Client list:** planners you've worked with, derived from `events` and `briefs`. UI only.
4. **Dual-role and in-house technician home:** pending a founder decision.

## QA
- **Logic:** `tests/unit/production-home.test.mjs`.
- **Real renders:** `tests/unit/production-home.render.test.mjs`, covering the component and home-page routing.
- **Layout and accessibility:** `tests/mock/render-shots.mjs` on the CI-rendered HTML at phone, tablet and desktop, light and dark. Checks: overflow, 4px corners, no default-blue links, keyboard focus on every control. Role views without the dashboard are checked as unchanged.

The sidebar in these shots is a test frame, not the app's Shell.

| Desktop light | Desktop dark | Phone dark |
|---|---|---|
| ![](production/prod-normal-desktop-light.jpg) | ![](production/prod-normal-desktop-dark.jpg) | ![](production/prod-normal-phone-dark.jpg) |

| Load errors (tablet) | No warehouse access | Home page, production staff |
|---|---|---|
| ![](production/prod-errors-tablet-light.jpg) | ![](production/prod-no-gear-desktop-light.jpg) | ![](production/homepage-production-desktop-light.jpg) |
