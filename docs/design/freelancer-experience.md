# Freelancer Experience: inventory and design plan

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

## Phase 2 and Phase 3 (proposed, not started)

**Phase 2:** My Schedule (offers, call-change answers and hours with the same tokens), Gigs and Invoices.
- Mobile order: put the calendar right after offers. Today it comes after every main-column section, because the side column stacks below. Reordering across columns needs either a layout change or `display: contents`, which has accessibility caveats, so it is proposed rather than done here.

**Phase 3:** Notifications, Messages, History, Bulletin, Tasks, Classes and Jobs, using the same tokens.
- If the founder approves, also align the app-wide `--pri` to `#8208C9` for every role.

## Unresolved functional findings (flagged, not changed)

1. **Two money formats:** the dashboard's invoice amounts use `money` from `src/lib/memberships.ts` (`$1250.00`, no thousands separator), while `Shell.money` formats `$1,250.00`. The dashboard should use one format. This needs a decision on which helper is canonical.
2. **Past calls still count:** "Next call" and "Offers waiting" include calls dated today whose call time has already passed. The date comparison ignores the time of day.
3. **Global link styling:** the shared home and other shared pages have the same browser-default blue, underlined list-row links that this PR fixes only inside the freelancer view. This is a Phase 3 candidate.
4. **Dual-role accounts** (roster plus company) don't get the freelancer dashboard. This is intentional per PR #14, but needs product confirmation.

## Engineering QA (no accounts, no network, no deployment)

| Check | Command | What it covers |
|---|---|---|
| Dashboard rule tests | `npm run test:unit` (also in CI) | Role gate, the call shown during a pending call change, quiz actions |
| Visual mock and layout checks | `node tests/mock/freelancer-home.mjs` | Real stylesheets with markup mirroring the component, at 390, 820 and 1366px in light and dark. Checks: no horizontal overflow, 4px corners, brand primary, tile and column layout, no default-blue links, section spacing. Screenshots go to `shots/` |
| Type check and build | CI (`ci.yml`) | Whole app |

**The visual mock is not a render of the React component.** Signed-in acceptance on real data is the founder's step after the designs are complete.

## Screenshots (visual mock, fictional data)

| | Light | Dark |
|---|---|---|
| Desktop 1366px | ![](freelancer-home/freelancer-home-desktop-light.jpg) | ![](freelancer-home/freelancer-home-desktop-dark.jpg) |
| Tablet 820px | ![](freelancer-home/freelancer-home-tablet-light.jpg) | ![](freelancer-home/freelancer-home-tablet-dark.jpg) |
| Phone 390px | ![](freelancer-home/freelancer-home-phone-light.jpg) | ![](freelancer-home/freelancer-home-phone-dark.jpg) |

Fonts: the mock runs offline, so Merriweather and Inter fall back to Georgia and system fonts. Spacing and colors match the stylesheets.
