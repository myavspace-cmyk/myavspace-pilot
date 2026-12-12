# Labor Department Experience (and labor-provider companies)

**Who it's for:** both groups coordinate crew for requests routed to them, so they share one **crew desk** home:
- the **Labor department** of a production company: members whose membership has `department = 'labor'` and who aren't company admins;
- **office staff of labor-provider companies.**

**Who keeps their current home:**
- production company admins keep the production dashboard;
- the warehouse department and other production staff keep the production dashboard;
- in-house technicians keep the shared home (this is fail-closed: if the technician check fails, they also keep the shared home);
- dual-role accounts keep the shared home; their redesign is in workspace Proposal 3.

## Crew desk
- **At a glance:** action required, seats to fill, waiting on crew, hours to review, gig applicants, crew invoices to pay, and crew on the roster.
- **Requests to staff:** requests routed to this labor org from today on. Each shows crew confirmed of the headcount, offers waiting for an answer, declines while seats are still open, and seats still to fill (or "Covered"). Filled requests count as fully staffed.
- **Hours to review:** submitted hours for **this labor org's crew only**. Production staff can also read outside providers' crew hours, so those are filtered out.
- **Open gigs:** each gig with its number of applicants.
- **Crew invoices:** invoices received and not yet paid.
- **Tools:** the Crew or Staff Roster, Crew Schedule, Gigs (labor providers), Billing, Find freelancers and History.
- **Errors and dates:** each failed query shows its own error (never an empty state), and tiles show "—". The platform date comes from `pilot_today()` with a Chicago fallback and a notice.

**Data:** the same tables and row-level security as the show pages, Crew Roster, Gigs and Billing. No new queries against new data, and no database, permission or theme changes. Company colors are kept.

## Tests
- 3 logic tests: routing, crew counts and the hours filter.
- 6 real-render tests of the component and home-page routing. Routing covers labor staff, the Labor department, a production admin, the warehouse department, a failed department lookup, an in-house tech, a failed tech check, dual-role and a planner.

**Next:** labor-provider pages (Crew Roster, Gigs, Crew Schedule, Billing) get the same `pd` styling and error states as the production pages, followed by the planner experience.

## QA
- **Layout and accessibility** on the CI-rendered HTML: 18 views, 0 failures.
- **Fixed in QA:** a request with every seat offered but not all confirmed showed "Covered". It now shows "All seats offered", and "Covered" appears only when the headcount is confirmed.

These shots are taken against an older render; the "All seats offered" fix isn't shown. The sidebar is a test frame, not the app's Shell.

| Desktop light | Phone dark | Load errors | Labor department (dark) |
|---|---|---|---|
| ![](labor/desk-desktop-light.jpg) | ![](labor/desk-phone-dark.jpg) | ![](labor/desk-errors-tablet.jpg) | ![](labor/desk-department-desktop-dark.jpg) |

## Review fixes (ChatGPT, Issue #12 comment 7655140857)
- **Office staff vs technicians:** `is_inhouse_tech` is now checked for labor providers too; before, the check only ran for production companies. A technician on the company's own roster, or a failed check, keeps the shared home. Tested.
- **Financial permissions:** crew invoices, pay rates and the Billing link show only when `handles_crew(org)` is true, the same rule as Billing and the `crew_invoices` policy. They are hidden when the check fails. Tested.
- **Unresolved older requests:** a new "Past requests still open" section and tile: routed requests from the last 60 days that never got their full crew.
- **Accurate counts:**
  - lists are bounded: requests 100, past 50, hours 8, gigs 20, invoices 5;
  - tiles use exact database counts;
  - hours are filtered to the labor org in the query (an inner join), so the count is exact;
  - "and N more" notes appear when a list is cut.
- **Real Shell integration:** new tests render the home page inside the **actual** Shell. They check the menu each role gets, the active Home item, Feature Management hiding Gigs (in the menu and on the desk), and the company scope on `<main>`.

## Labor pages
- **Company styles for all company views:** `companyStaff(s)` gives production, labor-provider and planner views the shared company styles (`pd.css`). Freelancer-only views keep their own styles, and dual-role accounts stay unstyled until workspace switching ships.
- **Gigs (labor provider):** a load error replaces "No gigs posted yet".
- **Crew and Show Schedule:** a failed shows load shows an error in agenda and calendar views. Failed crew rosters are flagged with "may be missing calls".
- **Billing:** a crew invoices load error replaces "No crew invoices yet".
- **Show page (every role):**
  - if positions or offers fail to load, the page shows an error and **no position list**, so nobody can send duplicate offers or edit positions on partial data;
  - if worked hours fail to load, hours can't be reviewed;
  - the roster, quote, files and activity show friendly errors, never raw database messages.
- **QA:** 174 views, 0 failures, on CI-rendered labor, show-page and real-Shell pages.

| Crew desk inside the real Shell |
|---|
| ![](labor/real-shell-labor-desk.jpg) |
