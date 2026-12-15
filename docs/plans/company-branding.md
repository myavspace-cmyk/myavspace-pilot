# Dynamic company branding (switch `company_branding`, OFF by default)

Company branding is a **standard feature for every company account, not a paid add-on.** The switch is only a rollout
control for the pilot; nothing checks a plan or a payment.

## Who sees what (owner decisions, 2026-12-15 16:20)
| Account | Header and colors |
|---|---|
| Freelancer (no company) | MyAVSpace logo, name and purple, unchanged |
| Company member: production, labor company, event planner, and their staff, labor-department and warehouse members | That company's logo (or a monogram), name, slogan and color |
| Company without branding settings | Its name and a monogram, with MyAVSpace colors |
| MyAVSpace administrator, **in the MAVS Admin area** (`/admin`) | MyAVSpace |
| MyAVSpace administrator **elsewhere** | Same rule as everyone else (their own company's branding if they belong to exactly one) |
| Member of **more than one** company | MyAVSpace, as a **temporary fallback** (see "Company switching" below) |

Unchanged in every account:
- **Watermark:** the MyAVSpace watermark appears only on Home (`active === "/"`), for every account type.
- **Semantic colors:** confirmed, pending, declined, cancelled, warnings and errors keep their standard colors
  (`--green`, `--amber`, `--red`, `--redd`, their backgrounds, and the calendar's `--wk-conf` / `--wk-pend`). The
  brand CSS no longer sets `--wk-conf` (the earlier draft did), and a test fails if it ever sets any semantic token.
- **Light and dark modes, typography and 4px corners:** the brand CSS sets colors only (tested: no `border-radius`
  or `font-*`).

## Company switching
Secure company switching **does not exist on main**. Draft PR #34 ("Workspace switching, ships off") designs it: an
untrusted cookie validated against memberships on every request, plus write guards. Until it ships, people in more
than one company see MyAVSpace branding. When #34 lands, `resolveBrand` takes the selected company instead of
falling back: a one-line change plus tests, recorded here for future development.

## Related drafts
- **#33 Unified Branding Phase A (brand tokens)** and **#38 Branding Phase B (company and personal accent colors)**
  are earlier drafts, not on main. #38 overlaps with this PR's company color.
- This PR is the one built to the 2026-12-15 requirements: logo, name, slogan and color; the admin-area rule; the watermark; semantic colors. #38's *personal* accents are out of scope here.
- **Recommendation:** retire #38's company-accent part in favour of #74, and keep #33's token clean-up as a separate review. This PR assumes no code from #33 or #38.

## How
**`src/lib/brand.ts`** (pure, unit-tested):
- `resolveBrand(memberships, inAdminArea, branding)` picks the brand from the session's memberships only and ignores
  a branding row for any other company.
- `tokens()` derives accessible light and dark tokens from one color (button text ≥ 4.5:1, brand text on cards
  ≥ 4.5:1, tested over 410 colors in both themes).
- `brandCss()` overrides only the brand tokens `--pri*`, `--onpri`, `--qz-*` and `--peak*`, scoped to
  `.app[data-brand=company]`. Only validated `#rrggbb` values reach the CSS.

**Shell:**
- The sidebar, mobile header and drawer show the brand, and a compact mark sits next to the bell.
- With the switch off, the markup is exactly today's.
- If the table or the logo is missing, the app shows the company name with MyAVSpace colors; nothing fails.

**Settings:** Team & invites → Company branding, for company admins only:
- color;
- slogan (80 characters);
- logo: PNG, JPEG or WebP (checked by content), at most 512 KB, SVG refused.

After a logo is replaced or removed, the old file is deleted. A refused save deletes the file it just uploaded.

**No leaks:**
- the brand is computed on the server for each request, from the session;
- nothing is stored in the browser;
- the logo is used only from the company's own folder, as one-hour signed URLs.

## Database: security review package (draft, NOT applied)
Files:
- `company-branding.migration-draft.sql`: one transaction, with preflight;
- `company-branding.rollback-draft.sql`: removal script, not a routine step;
- `company-branding.isolation-tests.sh`: 52 checks, run on a throwaway full-schema copy of the seeded harness.

**What the migration adds:**

| Object | Protection |
|---|---|
| `org_branding` (one row per company) | RLS on. Select only for members of that company (`is_member`). `authenticated` has column SELECT only; anon has nothing. No insert/update/delete grants. |
| `set_org_branding()` | Security definer, `search_path=''`. Company admin only (`is_org_admin`), company kinds only. Validates color and slogan. The logo must already exist in that company's folder. |
| Bucket `org-logos` | Private, 512 KB, PNG/JPEG/WebP. |
| Storage policies | **Read:** members of the folder's company. **Upload:** that company's admins, strict file-name pattern. **Delete:** that company's admins, never the logo in use. No update policy: uploads never overwrite. |

The **preflight** refuses to run when any of these is true:
- the feature is already applied;
- the bucket or `org_logos_*` policies exist;
- `is_member`, `is_org_admin`, `safe_uuid` or `storage.foldername` is missing;
- `is_member` or `is_org_admin` is not security definer.

**Compatibility with existing accounts:**
- no change to `orgs` or any existing table (the orgs checksum is identical before and after);
- no rows are created, so every company keeps its name with MyAVSpace colors until its admin sets branding;
- the app works whether the migration is applied or not, and with the switch on or off;
- deleting a company removes its branding row only.

**Rollback:**
1. Turn the switch off. This needs no database change, and everyone sees MyAVSpace at once.
2. Forward-fix any defect.
3. Only if the feature must be removed entirely, run the rollback draft. It drops the policies, the function and the table. Logo files remain unreadable to members (no policies). An operator can then empty and delete the bucket from the Storage API, because Supabase blocks SQL deletes on `storage.objects`.

**Results** (fictional seed, 52/52 pass; the output is in the PR comment). The checks cover:
- **uploads:** only the company's own admins, into their own folder; SVG and path-traversal names are refused;
- **setting branding:** cross-company attempts, technicians, freelancers and direct inserts are refused; bad colours and markup in the slogan are refused;
- **reads:** each company sees only its own row; a member of two companies sees both rows (the app still shows MyAVSpace); the planner, the labor-company admin, the freelancer and anon see none;
- **logo files:** listing them is limited to the logo's own company;
- **deletes:** the logo in use can't be deleted; only the owning company's admin can delete unused logos;
- **removal:** the cascade on company delete and the rollback work, and a second run of the migration or the rollback is refused.

## Screenshots: real Shell renders from CI
`docs/screenshots/company-branding/` holds 14 shots, each at desktop 1280×800 and mobile 390×844. The scenarios are:
- switch off;
- freelancer;
- production admin (light and dark);
- production technician;
- labor company with no logo (light and dark);
- planner;
- company without settings;
- very light company colour (light and dark);
- multi-company member;
- MAVS Admin area;
- a MAVS admin outside the admin area.

**How they are produced:**
1. `tests/unit/company-branding.render.test.mjs` renders the **real** `src/app/Shell.tsx`, with the switch on and fake Supabase data.
2. In GitHub Actions it prints each page as a `RENDER-HTML` line.
3. `shots.py` takes the HTML from that CI log, wraps it the way `layout.tsx` does with the real stylesheets, and photographs it in Chromium.
4. The only substitution is the fake signed logo URL, which is served with `sample-logo.png`.

The page body is a small sample (buttons, a link and status chips), not a real page, to show brand colors next to semantic ones. These are not screenshots of a deployed app: nothing was deployed.
