# Public landing page redesign

**Positioning:** MyAVSpace connects live event planning, production, staffing, scheduling and execution, "from the first quote to the final strike."

## What changed (code)
- **New sections, all editable in MAVS Admin → Content Management → Landing page:**
  - **Pilot note** under the hero: limited pilot, billing off, no guaranteed work, fictional data.
  - **Built for every team on the show:** six account types. Each has who it's for, benefits (up to 6) and *Planned* items (up to 3) that are labelled on the page.
  - **From the first quote to the final strike:** the show flow, planner → production company → labor department, provider or internal team → crew → completion, plus a note that the path is flexible.
- **Example show panel:** the old marketplace phone mockups are replaced by an example show with fictional data (quote approved, gear list, crew 12 of 14 confirmed, show sheet, wrap), labelled as an example.
  - The existing "show phones" switch now turns this panel on or off.
  - The phone 1 image becomes an optional screenshot that replaces the panel.
  - The phone 2 value is kept unchanged.
- **Header links:** "Who it's for" and "How it works" appear only when those sections are shown.
- **Sign-ups:** when sign-ups are closed in Platform Settings, the Join section shows the closed message.
- **SEO title and description:** these describe the platform, not a marketplace. They are the same metadata for `/`, so a signed-in browser tab shows the new title too; no signed-in page content changes.
- **Unchanged:**
  - every existing admin control (hero, banner, Explore, network diagram, Join, photo strip, login page, footer, versions, preview, publish, restore);
  - auth links and the logo;
  - `#8208C9`, the existing fonts and 4px corners.
- **Responsive:** 3, 2 and 1 columns; the headline wraps on phones.

## Truthfulness
- Every default benefit maps to a page that exists; the test checks this against the routes.
- Not-built items are labelled *Planned* (the production "client directory").
- **Sign-up is not invite-only:** live Platform Settings show `registration_open = true` for freelancer, planner, production and labor. The copy therefore says "limited pilot", and only labor departments and in-house staff "join by invitation from their company", which matches team invites. Flagged for review: if the pilot should be invite-only, that is a Platform Settings change, not copy.
- Nothing implies open enrollment for all types, live payments or guaranteed work.

## Database
**No changes needed.**
- Landing content is one JSON document (`landing_content.draft/published`). `landing_check` requires the existing sections but accepts new keys, and still validates every `link` and `image` anywhere in the document.
- The new sections are saved by the existing `admin_landing_save` and published by the existing `admin_landing_publish`, with versions and restore.
- Sizes are clamped in code (`platformOf`); text renders as plain text, never HTML.
- **Optional, for separate approval:** add the same size limits for `roles`, `workflow` and `pilot` to `landing_check` so the database enforces them too.

## Content publication needed (admin, no deploy)
Until an admin publishes, the live hero still reads "THE AV INDUSTRY / MARKETPLACE" and the Join section reads "JOIN THE MAVS / OPEN MARKETPLACE". The new sections show their defaults right away.

To switch the copy, open Content Management → Landing page → **Load suggested platform copy into draft**, then preview and publish. The suggested copy:
- **Hero:** "FROM THE FIRST QUOTE / TO THE FINAL STRIKE", "One platform. Every team. Every event."
- **Join:** "JOIN THE / MYAVSPACE PILOT", with truthful benefits.
- **Network diagram:** the six account types plus Gear & rentals and Venues.

## Rollback
- **Code:** revert the merge commit.
- **Content:** publishing is versioned (Content Management → Published versions → Copy into draft → Publish).
- Older content without the new sections still renders.

## QA
- Real render tests: `tests/unit/landing.render.test.mjs`.
- Layout and accessibility: `tests/mock/landing-shots.mjs` on the CI-rendered HTML, with the real `landing.css` and images, at 390, 820 and 1366 px. Checks:
  - no horizontal overflow;
  - the headline doesn't overlap the example panel;
  - 4px corners;
  - every image has alt text;
  - one h1 and no skipped heading levels;
  - keyboard focus visible on every link.

| Live content today (desktop) | Suggested copy (desktop) | Suggested copy (phone) |
|---|---|---|
| ![](landing/landing-live-desktop.jpg) | ![](landing/landing-suggested-desktop.jpg) | ![](landing/landing-suggested-phone.jpg) |

| Admin-edited (tablet) | Sign-ups closed, admin screenshot |
|---|---|
| ![](landing/landing-edited-tablet.jpg) | ![](landing/landing-closed-desktop.jpg) |

## Industry photography, Warehouse Management, one-line Join headline (follow-up)
- **Photos:** every Explore card and photo-strip cell shows a built-in WebP photograph from `/public/brand/lp-*.webp` (480 and 800 px, lazy-loaded with fixed dimensions) under a dark purple overlay. An admin upload always wins; the built-in photo only fills an empty spot. Strip photos are matched on the label.
- **Warehouse Management** is its own category, after Transportation & Logistics, linking to the existing warehouse tools (inventory, kits, shortage check), so it isn't labelled "Coming soon". Drafts saved before it existed show it in the editor marked "New, saved with the draft".
- **Network diagram:** Warehouse Management and one combined Transportation & Logistics node are always shown (a plain "Transportation" or "Logistics" label is shown combined; never two nodes). Existing nodes keep their icons; labels wrap onto two lines and are larger on phones.
- **Join headline:** each line stays on one line at every width (Merriweather Bold kept). The font size follows the column width and the longer line's length.
- **Database:** no change. The photos sit in `/brand`, which `landing_check` already accepts.
- **Warehouse link access** (`tests/unit/warehouse-access.render.test.mjs`, real page, fake sessions): production company office staff and admins (`sees_gear`) open the warehouse; planners, labor providers, independent freelancers and in-house technicians are sent to their home page; signed-out visitors go to sign-in. The card's description says it is for production company warehouses.
- **Real Merriweather check** (live production page, built-in browser, read-only): Merriweather 700 loads (`document.fonts`, computed family). "OPEN MARKETPLACE" is 10.97em in Merriweather Bold (Georgia fallback 11.72em) against the 12.8em budget (16 × 0.8em). With this branch's CSS applied in the browser it stays on one line with no overflow at 320 (240px in a 280px column), 360, 390, 430 and 1366px.
