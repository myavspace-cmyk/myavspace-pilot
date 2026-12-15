# Event Planner Experience (phase 1)

**Who gets it:** planner office accounts, meaning a planner membership, not dual-role, and a successful membership lookup.

**Planner home:**
- **Waiting for your decision:** quotes sent for approval, and proposed changes.
- **Upcoming shows:** the next 30 days, this planner's shows only.
- **Quote requests:** each request with "N of M quoted" and a "compare quotes" prompt.
- **Invoices to pay:** overdue ones flagged, with the note that billing is off in the pilot.
- **Recent shows:** each links to its recap.
- **Also:** action required and planner tools.

**Data:** existing tables and RLS. Each query that fails shows its own error, and the platform date is used. Company styles (`pd`, `phome.css`).

**Tests:** 3 real-render and routing tests. QA: 18 views, 0 failures.

**Already covered by earlier passes:** the planner pages (Quote requests, the show page, Money, Schedule, History) already have company styles and error states.

| Desktop | Phone (dark) |
|---|---|
| ![](planner/prod-planner-normal-desktop-light.jpg) | ![](planner/prod-planner-normal-phone-dark.jpg) |
