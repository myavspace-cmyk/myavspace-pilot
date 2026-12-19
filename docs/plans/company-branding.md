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
- logo: PNG, baseline or progressive JPEG, or still WebP; at most 512 KB and 2048 x 2048 pixels; exported without
  metadata (no EXIF, colour profile, text or comments); no SVG, no animation, nothing after the image.

A save is one database call. A save made from an out-of-date page is refused ("Someone else changed the branding"),
and there are no separate logo files, so a refused or concurrent save leaves nothing behind.

**No leaks:**
- the brand is computed on the server for each request, from the session;
- nothing is stored in the browser beyond the normal HTTP cache, which must ask the server again before every use;
- the logo is served by this app at `/api/company-logo/<company>?v=<n>`. The database checks on every request that
  branding is switched on there and that the person is a member now. There are no signed URLs, so nothing keeps
  working after a switch-off or after someone leaves the company.

## Database: security review package, revision 2 (draft, NOT applied, NOT yet executed)
Revision 2 (MAVS-V1-D4-REMEDIATION-001) answers the four findings in #12 7862752114:

| Finding | Revision 2 |
|---|---|
| 1. Validation on every publication path | The logo bytes are stored in the branding row and can only be published through `set_org_branding`, which validates them with `org_logo_check` (the same rules as `src/lib/logo-check.ts`: structure walk, allow-listed chunks and markers, exact end of file, 2048 px and 512 KB). A check constraint applies `org_logo_check` to every write by any role. The app also verifies PNG checksums and fully decompresses PNG image data. One logo per company: storage is bounded at 512 KB per company. |
| 2. Access after switch-off or revocation | No Storage bucket and no signed URLs. `get_org_branding` and `get_org_logo` check the database switch (`org_branding_switch`, off by default) and `is_member` on every call. The logo route sends `Cache-Control: private, no-cache` with an ETag, so a browser must ask again before each use and gets nothing once the person has left or branding is off. Images are served with `nosniff` and a sandbox CSP. |
| 3. Concurrent replacement and retirement | `set_org_branding` locks the company's row, re-checks admin rights and the switch under the lock, and refuses a save whose `version` is stale. Each logo change takes the next `logo_version`; versions are never reused. Replacing or removing a logo is one row update: there is nothing to orphan. |
| 4. Rollback | The rollback turns the database switch off first, drops the read and save functions, revokes every privilege and verifies the result. It keeps the branding data and can be run again. Re-applying the migration reuses the kept data, with branding still off. Deleting the data is a separate, explicitly approved step. |

Files:
- `company-branding.migration-draft.sql`: one transaction, with preflight and post-check;
- `company-branding.rollback-draft.sql`: contain, remove access, keep data, verify; repeatable;
- `company-branding.isolation-tests.sh`: runtime checks for a throwaway full-schema copy. **Not yet run**; running it
  needs separate authorization.

**What the migration adds:**

| Object | Protection |
|---|---|
| `org_branding` (one row per company) | RLS on with no policies; no privileges for `anon`, `authenticated` or `service_role` (post-check: nobody but the owner holds any). Colour, slogan, logo bytes and type, `logo_version`, `version`. |
| `org_branding_switch` (one row) | Off by default. Turning it on is a separate approved statement. Same no-privilege rules. |
| `org_logo_check(bytea)` | Pure validation, immutable, `search_path=''`, not executable by clients. Used by the save function and the check constraint. |
| `get_org_branding()`, `get_org_logo()` | Security definer, `search_path=''`. Switch on and `is_member` on every call. |
| `set_org_branding()` | Security definer, `search_path=''`. Company admin only, company kinds only. Locks the row, re-checks, version check, validates colour, slogan and logo. |

The **preflight** refuses to run when:
- revision 1 objects exist (the `org-logos` bucket, `org_logos_*` policies or the old function);
- the feature is already applied;
- branding tables exist but are not exactly the revision 2 tables;
- `is_member` or `is_org_admin` is missing or not security definer.

**Compatibility with existing accounts:**
- no change to `orgs` or any existing table;
- no rows are created, so every company keeps its name with MyAVSpace colors until its admin sets branding;
- the app works whether the migration is applied or not, with either switch on or off;
- deleting a company removes its branding row only.

**Recovery:**
1. Turn the `company_branding` app switch off, or the database switch (immediate for every request). Neither
   removes anything.
2. Forward-fix any defect.
3. If access must be removed from the database, run the rollback draft. It keeps the data; re-applying restores it.

**Evidence so far:** unit tests only (no SQL has been executed): `company-branding.media.test.mjs`,
`company-branding.access.test.mjs`, `company-branding.sql.test.mjs` and the updated `company-branding*.test.mjs`.
Runtime evidence for revision 2 (applying, validation in the database, revoked members, races, rollback and
re-apply) is pending separate authorization.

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
4. The only substitution is the app's logo path (`/api/company-logo/...`), which is served with `sample-logo.png`.

The page body is a small sample (buttons, a link and status chips), not a real page, to show brand colors next to semantic ones. These are not screenshots of a deployed app: nothing was deployed.
