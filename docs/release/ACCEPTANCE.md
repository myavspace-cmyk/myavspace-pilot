# Founder acceptance checklist (signed-in, on a preview with internal test accounts)

Use one internal test account per type. First pass with all new flags **off** (today's product); second pass with the
flags on for those accounts only (`allow_users`). Mark each line pass/fail with a note.

**Every account:** signs in and out; menu shows only its own items; pages are purple with 4px corners; text readable in
light and dark mode; phone width works; no other company's data visible.

1. **Freelancer** — home shows upcoming gigs, offers and invoices; accept an offer; submit hours; send a crew invoice;
   apply to a gig; *(flags on)* sees only the run of show and floor plan of rooms they're booked in.
2. **In-house technician** — staff home with "My Schedule"; no invoices, gigs or office-only menu items; submit hours
   for a company booking; *(flags on)* only their rooms' run of show and plans; no editing.
3. **Production company (admin)** — dashboard, shows, quotes, staffing gaps; route and offer crew; *(flags on)* add
   rooms, edit and import a CSV run of show, print it, assign crew to rooms, share a room with the planner, change the
   time zone, upload and publish a floor plan, set the company color; switch workspace between two companies and
   confirm a form opened in one is refused in the other.
4. **Labor provider** — crew desk: requests, hours to review, past-unresolved items, billing; send a labor invoice;
   *(flags on)* sees run of show and plans only for rooms with its requests.
5. **Event planner** — planner home: shows, quotes, changes, invoices; request quotes from Find AV; approve a quote;
   *(flags on)* with two planning companies, the request is filed under the active one; sees shared rooms only.
6. **Platform admin** — admin pages unchanged and always purple (no custom color); feature flags list shows the four
   new flags **off**; turning one on for a test account affects only that account.
