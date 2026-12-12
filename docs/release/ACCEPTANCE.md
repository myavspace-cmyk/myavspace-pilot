# Founder acceptance checklist (signed-in, on a preview with internal test accounts)

Use one test account per type. First pass with all new flags **off** (today's product). Second pass with the flags on
for those accounts only: `status = 'on'`, `rollout_pct = 0`, `allow_users = {test ids}` (see RELEASE.md step 5).
Mark each line pass/fail with a note.

**Every account:** signs in and out; menu shows only its own items; pages are purple with 4px corners; text readable in
light and dark mode; phone width works; no other company's data visible.

1. **Freelancer** — home shows upcoming gigs, offers and invoices; edit a show note in two tabs: the second save is
   refused, nothing lost; accept an offer; submit hours; send a crew invoice;
   apply to a gig; *(flags on)* sees only the run of show and floor plan of rooms they're booked in.
2. **In-house technician** — staff home with "My Schedule" showing only bookings with the employer; no invoices,
   gigs or office-only menu items; typing an office address (e.g. /crew, /billing) sends them home; submit hours
   for a company booking; *(workspaces on, also office staff at another company)* office pages open while working as
   that other company and are refused while working as the employer; *(flags on)* only their rooms' run of show and plans; no editing.
3. **Production company (admin)** — dashboard, shows, quotes, staffing gaps; route and offer crew; *(flags on)* add
   rooms, edit and import a CSV run of show, print it, assign crew to rooms, share a room with the planner, change the
   time zone, upload and publish a floor plan, set the company color; switch workspace between two companies and
   confirm a form opened in one is refused in the other.
4. **Labor Department (production company staff in the labor department)** — crew desk for its own company's
   shows; can route, offer and review hours; sees crew pay and labor invoices; no gigs if turned off; not shown other
   companies' crew; *(flags on)* sees run of show and plans for its company's rooms, cannot change sharing or time zone.
5. **Labor provider** — crew desk: requests, hours to review, past-unresolved items, billing; send a labor invoice;
   *(flags on)* sees run of show and plans only for rooms with its requests.
6. **Event planner** — planner home: shows, quotes, changes, invoices; request quotes from Find AV; approve a quote;
   *(flags on)* with two planning companies, the request is filed under the active one; sees shared rooms only.
**Additional role — Platform admin (MyAVSpace team)** — landing page: save in one browser, then save or publish from
a second browser opened earlier: the second is refused with "changed by … after you opened this page"; admin pages unchanged and always purple (no custom color);
the feature list shows the four new flags **off**; the test-only setting above turns a feature on for the test accounts
and nobody else (check with a non-test account and a team account).
