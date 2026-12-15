# Dynamic company branding (switch `company_branding`, OFF by default)

## Who sees what
| Account | Header and colors |
|---|---|
| Freelancer (no company) | MyAVSpace logo, name and purple, unchanged |
| Company member: production, labor company, event planner, and their staff, labor-department and warehouse members | That company's logo (or a monogram), name, slogan and color |
| Company without branding settings | Its name and a monogram, with MyAVSpace colors |
| MyAVSpace platform administrator | MyAVSpace, everywhere |
| Member of **more than one** company | MyAVSpace. No company's brand is ever shown next to another company's work (see Decisions) |

**Watermark:** the faded MyAVSpace watermark appears only on the Home dashboard (`active === "/"`), for every account type. It was already rendered nowhere else, and a test now pins that.

## How
**`src/lib/brand.ts`** (pure functions, unit-tested):
- **Choosing the brand:** `resolveBrand` picks the brand from the session's memberships only, and ignores a branding row for any other company.
- **Colors:** `tokens()` derives accessible light and dark tokens from one brand color:
  - button fill with its text ≥ 4.5:1;
  - brand-colored text on cards ≥ 4.5:1 (light `#ffffff`, dark `#17151f`);
  - hover and tint colors.
- **CSS:** `brandCss()` overrides the existing theme tokens: `--pri*` (navigation, buttons, tabs, badges, cards), `--wk-conf` (calendar), `--qz-*` (quizzes) and `--peak*` (calendar heat). It is scoped to `.app[data-brand=company]`, in light, dark and system dark. **Only validated `#rrggbb` values reach the CSS.**

**Rendering:**
- **Shell:** the sidebar, mobile header and mobile drawer show the brand, and a compact mark sits at the top right next to the bell. It uses Merriweather for the company name and the 4px corners.
- **Switch off:** exactly today's markup. When the database update is missing, the app falls back to the company name with MyAVSpace colors.

**Settings:** Team & invites → **Company branding**, for company admins only: color, slogan (80 characters) and logo.
- **Logo checks:** PNG, JPEG or WebP, detected by content; at most 512 KB; SVG refused. It is uploaded to the company's own folder in a private bucket and served as one-hour signed URLs.

**No leaks between accounts or companies:**
- the brand is computed on the server for each request from the signed-in session;
- nothing is stored in the browser (no local storage or cookie);
- the logo is used only from the company's own folder;
- signing out returns to the MyAVSpace login page.

## Database (draft only; needs separate approval)
**`company-branding.migration-draft.sql`:**
- `org_branding`: color, slogan, logo path; RLS so that **only members of that company can read it**;
- `set_org_branding()`: company admins only, with validation;
- a private `org-logos` bucket: 512 KB, PNG/JPEG/WebP, folder = company, admins write and members read.

**Full-schema results (fictional seed):**
- the D admin can set D's branding;
- refused:
  - a D tech;
  - an E admin setting D's branding;
  - E's logo path;
  - a bad color;
  - a `<script>` slogan;
  - a logo that wasn't uploaded;
  - a direct insert;
- **reads:**
  - D's admin, tech and labor department see D's branding;
  - the E admin sees E's;
  - the planner, the labor-company admin and the freelancer see none;
  - the dual member sees both rows, but the app shows MyAVSpace;
- **logo uploads:** the D tech, the E admin and an SVG name are refused; the D admin is allowed. Logo files can be seen only by members of the logo's company.

## Decisions to confirm
1. **Multi-company members see MyAVSpace.** The alternative is a company switcher, which is a larger change.
2. **Platform admins see MyAVSpace everywhere**, including when they also belong to a company.
3. **Status colors stay semantic:** confirmed is green and pending is amber on calendars and chips. Company color covers navigation, buttons, tabs, selected states, links, badges, quiz and calendar-heat accents.

## Screenshots
See `docs/screenshots/company-branding/`: desktop 1440×900 and mobile 390, for 11 scenarios.
- **What they are:** **static renders** of the branch's real stylesheets and real `brandCss()` output, with markup mirroring Shell and Brand. They were made with `render.py`, because this environment can't build Next.js (no package registry access).
- **Logos:** the companies and logos are fictional.
- **Mobile:** the renders omit the mobile menu bar.
- **Live screenshots:** they come from the #49 local stack once it is unblocked.
