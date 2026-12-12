# Freelancer Experience: inventory, design and Phase 2

Status: Phase 1, home dashboard. This is a draft for ChatGPT's technical review. The founder's visual review and signed-in acceptance happen after the designs are complete.

## Who this covers

The freelancer experience is for independent freelancers: accounts on a labor roster with no company membership (`showFreelancerHome`). Dual-role accounts keep the shared home. Their freelance work is in Schedule, Invoices and Gigs. No role, permission, membership, ad or data rule changes in this plan.

## Page inventory (what a freelancer sees today)

Menu order comes from `Shell.tsx`. The freelancer label is "Technician Menu" on mobile.

| Menu item | Route | State today | Phase |
|---|---|---|---|
| Notifications | `/notifications` | Shared list, demo styling | 3 |
| Home | `/` | **Freelancer dashboard (this PR)**, branded | **1** |
| Messages | `/messages` | Shared | 3 |
| Bulletin, Tasks, Classes, Gigs, Jobs (grouped) | `/bulletin` … `/jobs` | Shared demo styling; Gigs has the freelancer application flow | 2 (Gigs), 3 (rest) |
| My Schedule | `/schedule` | Offers, call changes, hours and calendar (largest freelancer page, 296 lines) | **2** |
| Invoices | `/invoices` | Crew invoices (pilot: recorded only) | 2 |
| History | `/history` | Shared | 3 |
| Skills quiz | `/quiz` | Already uses `#8208C9` (`--qz-*`), 4px corners | Reference |
| Suggest a Change, Help, Support | | Shared | 3 |
| Profile | `/profile` (`pro.css`) | Already branded: `#8208C9`, Merriweather, 4px | Reference |
| Plans & Billing, Settings | | Shared. **No billing changes** (billing is off in the pilot; Stripe is the owner's decision) | Out of scope |

## Design system for the freelancer experience

- **Brand:** purple `#8208C9` (hover `#6e07ab`) with black, white and dark gray. In dark mode, purple text uses `#c48af0` for contrast. Purple fills always carry white text.
- **Corners:** 4px on every box, tile, chip, button, notice and calendar cell. Progress rings stay round.
- **Type:** Merriweather for page titles and numbers, matching the profile and the landing page. Inter for everything else.
- **Light and dark:** colors come from the app's theme variables (`--card`, `--panel`, `--line`, `--ink`, `--mut`). Brand tokens are scoped (`--fh-p`, `--fh-p-ink`, `--fh-p-soft`), so nothing outside the freelancer view changes.
- **Responsive:**
  - Desktop has a main column plus a 320px side column, and the at-a-glance tiles sit in one row.
  - Tablet keeps the 280px side column down to 860px.
  - Below 860px there is one column, and the tiles go two by two.
- **States:** a failed query shows an error, never an empty state. Empty states say what to do next and link there.
- **Shared shell and navigation:** unchanged. The app-wide `--pri` (`#7a12c9`) is close to the brand but not exact. Changing it would restyle every role, so it is left for a separate, explicitly approved change.

## Phase 1 (this PR): home dashboard, UI only

Starting point: PR #14 (functional dashboard), carried onto current `main` with no conflicts.
- **New at-a-glance strip:** Next call, Offers waiting, Action required, Unread notices. These are the same numbers as the sections below, so there are **no new queries**. Each tile links to where the work is done, and shows "—" when its data failed to load.
- **Next call card:** a brand date tile (decorative; the full date stays in the text), purple accent, a purple primary action, and space before the next section.
- **List rows:** they no longer render as browser-default blue underlined links. Hovering or focusing shows the brand color.
- **Booking offers:** the count badge is filled when offers are waiting. The empty state links to Gigs and Availability.
- **Header:** room is reserved for the home watermark, as on the shared home.
- **Unchanged:** data access, queries, the role gate, ads (`AdSlot` stays above the dashboard; the database still decides who sees ads), membership rules and permissions.

## Phase 2 (this PR): Schedule, Gigs, Invoices, review fixes

Review fixes from ChatGPT's PR #23 review:
- **One money format:** the dashboard uses the canonical `Shell.money` (`$1,250.00`).
- **Past calls:** the platform clock is `pilot_today()`, the existing setting, so no new timezone is invented. Today's call stays listed and labelled "Today"; earlier calls drop out. Offers waiting for an answer are never hidden: a past-dated offer reads "Offer · date passed". There are boundary tests for both.
- **Clock failure:** if `pilot_today` fails or returns malformed data, the date falls back to America/Chicago, and a notice says "today" is approximate.
- **Calendar:** a notice appears when availability can't be loaded, and there is a "Limited" legend entry. On phones the calendar sits right after booking offers. It renders twice, with one copy shown per width, so no cross-column reorder is needed.
- **Call changes:** if the change details fail to load, the page never implies a confirmed revised time. It says "call time changed, see Schedule", and no answer buttons are shown.

New in Phase 2, using the same tokens and scoped to the freelancer view (`.fx`, `src/app/fx.css`):
- **My Schedule:**
  - brand next-call card;
  - an offers load error is shown instead of "Nothing on the schedule yet";
  - a change entry without details shows "call time changed" and no answer buttons;
  - notices for a change-load error and for the clock fallback.
- **Gigs:** a load error is shown instead of an empty list; the brand rate is highlighted.
- **Invoices:** load errors show "—" and a notice instead of `$0.00` or empty states.
- **Plain text links** (event names) use brand ink instead of browser blue.

**Changed for every role:** My Schedule's "today" now comes from `pilot_today()` for company users as well. Before, it came from the server clock (UTC), so after 6 PM Chicago time it was already "tomorrow". The page and data access are otherwise unchanged for companies. The company view gets no `.fx` styling, and a test covers that.

**Unchanged:**
- queries and RLS policies;
- the dual-role gate;
- navigation;
- booking and acceptance actions, hours submission and invoice actions;
- ads (free members only, decided by the database);
- billing (live billing is still off) and permissions.

**RLS (read-only check, no changes):** RLS is enabled on offers, call_changes, crew_invoices, gig_applications, memberships, labor_roster, worked_hours, staffing_requests and events. Freelancer access is limited to their own rows (`freelancer_id`/`user_id = auth.uid()`) or to `manages_offer`/`is_member`.

## Phase 3 (PR #25, stacked on #23)

The freelancer styling now reaches every page a freelancer uses. `Shell` takes an optional `fx` prop, and the pages pass `fx={showFreelancerHome(s)}`, so `<main>` gets the scoped `fx.css`. This is visual only and is never set in the admin area. Company and dual-role accounts are unchanged (tested).

Pages:
- Notifications, Messages (list and detail), History, Bulletin, Tasks, Classes, Jobs;
- Help, Support, Settings, Profile, Plans, Suggest, Skills quiz (all screens);
- the event page opened from Schedule and History.

**Error states instead of misleading empties:** action items, messages (a failed detail lookup is an error, not a 404), past shows, posts, tasks, classes, jobs, help articles and support requests.

**Data-safety holds (all roles):**
- **History:** if your saved notes can't load, editing is paused. Blank forms would overwrite the notes on save.
- **Jobs:** if your applications can't load, Apply and Withdraw are paused, so you can't apply twice.

**Platform date (all roles):** Tasks and Notifications decide "overdue" from `pilot_today()`, falling back to the Chicago date. Before, Tasks used server UTC, and Notifications dropped the overdue label whenever the RPC failed.

**Unchanged:**
- queries and RLS;
- who can post, pin, assign, list classes or post jobs (company admins only, tested);
- ads (slots kept; the database decides);
- billing, subscription limits, navigation and permissions.

Still open: app-wide `--pri` alignment for company accounts, and the dual-role dashboard; both need a product decision.

| Notifications (phone) | Messages (desktop dark) | History | History, notes error (phone) |
|---|---|---|---|
| ![](freelancer-phase3/page-notifications-phone-light.jpg) | ![](freelancer-phase3/page-messages-desktop-dark.jpg) | ![](freelancer-phase3/page-history-desktop-light.jpg) | ![](freelancer-phase3/page-history-notes-error-phone-light.jpg) |

| Bulletin (phone dark) | Tasks (phone) | Classes | Jobs (tablet dark) |
|---|---|---|---|
| ![](freelancer-phase3/page-bulletin-phone-dark.jpg) | ![](freelancer-phase3/page-tasks-phone-light.jpg) | ![](freelancer-phase3/page-classes-desktop-light.jpg) | ![](freelancer-phase3/page-jobs-tablet-dark.jpg) |

| Jobs, applications error (phone) | Help (dark) | Bulletin, company admin (unchanged) |
|---|---|---|
| ![](freelancer-phase3/page-jobs-apps-error-phone-light.jpg) | ![](freelancer-phase3/page-help-desktop-dark.jpg) | ![](freelancer-phase3/page-bulletin-company-desktop-light.jpg) |

## Engineering QA (no accounts, no network, no deployment)

| Check | Command | What it covers |
|---|---|---|
| Logic tests | `npm run test:unit` (CI) | Role gate, the call shown during a change, platform clock and fallback (CST and CDT), past-call and past-offer boundaries |
| **Real React render tests** | same (CI) | The actual components and pages rendered with mocked authorized data, through a fake Supabase client. Dashboard: normal, change, change-error, errors, clock-fallback, empty, long-text. Pages: Schedule (normal, offers error, changes error, clock fallback, company view), Gigs (normal, error), Invoices (normal, errors) |
| Rendered-HTML layout checks | `node tests/mock/render-shots.mjs <dir> <out>` | The HTML **from the CI render tests**, with the real stylesheets, at 390, 820 and 1366px in light and dark. Checks: no overflow, 4px corners, no default-blue links, exactly one calendar shown, phone calendar after offers, keyboard Tab reaches every visible link with a 2px focus outline |
| Static mock | `node tests/mock/freelancer-home.mjs` | The earlier hand-written markup mirror. Kept for reference; **it is not the component** |
| Type check and build | CI (`ci.yml`) | Whole app |

The render tests use stubbed Next.js and Supabase modules, so they don't prove server behavior. Signed-in acceptance on real data is still the founder's step.

## Screenshots (real component renders, fictional data)

| Dashboard, phone light | Dashboard, desktop dark | Schedule, desktop light | Schedule, phone dark |
|---|---|---|---|
| ![](freelancer-pages/normal-phone-light.jpg) | ![](freelancer-pages/normal-desktop-dark.jpg) | ![](freelancer-pages/page-schedule-desktop-light.jpg) | ![](freelancer-pages/page-schedule-phone-dark.jpg) |

| Schedule, change-load error | Gigs, phone dark | Invoices, tablet light | Invoices, load error |
|---|---|---|---|
| ![](freelancer-pages/page-schedule-changes-error-desktop-light.jpg) | ![](freelancer-pages/page-gigs-phone-dark.jpg) | ![](freelancer-pages/page-invoices-tablet-light.jpg) | ![](freelancer-pages/page-invoices-error-desktop-light.jpg) |

The sidebar in these shots is a test frame, not the app's Shell.

## Phase 1 screenshots (static mock, fictional data)

| | Light | Dark |
|---|---|---|
| Desktop 1366px | ![](freelancer-home/freelancer-home-desktop-light.jpg) | ![](freelancer-home/freelancer-home-desktop-dark.jpg) |
| Tablet 820px | ![](freelancer-home/freelancer-home-tablet-light.jpg) | ![](freelancer-home/freelancer-home-tablet-dark.jpg) |
| Phone 390px | ![](freelancer-home/freelancer-home-phone-light.jpg) | ![](freelancer-home/freelancer-home-phone-dark.jpg) |

Fonts: the mock runs offline, so Merriweather and Inter fall back to Georgia and system fonts. Spacing and colors match the stylesheets.
