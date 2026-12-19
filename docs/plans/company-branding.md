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
- logo: **PNG only** (V1); at most 512 KB and 2048 x 2048 pixels. It is decoded on the server and scaled down to fit
  256 x 256 (it is shown at 34 x 34). Text, EXIF, colour profiles and other metadata are dropped, because only the
  pixels are kept.

A save is one database call. A save made from an out-of-date page is refused ("Someone else changed the branding"),
and there are no separate logo files, so a refused or concurrent save leaves nothing behind.

**No leaks:**
- the brand is computed on the server for each request, from the session;
- nothing is stored in the browser beyond the normal HTTP cache, which must ask the server again before every use;
- the logo is served by this app at `/api/company-logo/<company>?v=<n>`. The database checks on every request that
  branding is switched on there and that the person is a member now. There are no signed URLs, so nothing keeps
  working after a switch-off or after someone leaves the company.

## Database: security review package, revision 3 (draft, NOT applied, NOT yet executed)
Revision 3 (MAVS-V1-D4-REMEDIATION-002) follows the independent review of revision 2. The finding: the database
couldn't check PNG checksums or decompress, so a direct admin RPC could store a file the app would refuse, and
`get_org_logo` returned stored bytes. Design approved by the founder: **decoded RGBA pixels, PNG-only uploads for V1,
at most 256 x 256.**

**The database never holds, accepts or returns an image file.**
- **Storage:** `org_branding` keeps `logo_rgba` (8-bit RGBA, row by row) with `logo_width` and `logo_height`.
- **Constraint:** a check constraint, wrapped in `coalesce(..., false)` so that a NULL result can't pass, allows either
  all three NULL (no logo) or 1-256 pixels a side with exactly width x height x 4 bytes. Any byte string that passes
  *is* a complete image: nothing compressed, no checksum, no metadata, no trailing data.
- **Writer:** `set_org_branding` takes pixels plus their size, never a file, and applies the same rule with a clear
  message. The post-check fails unless it is the only branding writer and no file validator exists.
- **Uploads:** `src/lib/logo-check.ts` decodes PNG files with bounds before allocating: ≤512 KB file, ≤2048 px a side,
  ≤16 MB decompressed (`maxOutputLength`). It checks every chunk CRC, decompresses the exact scanlines, undoes all row
  filters, and converts every colour type, depth, palette, transparency and Adam7 layout to RGBA. It then scales to
  fit 256 x 256.
- **Serving:** `/api/company-logo/<org>` builds a clean PNG from the pixels (IHDR 8-bit RGBA, one IDAT, IEND) and
  self-checks it with the decoder. It never passes stored bytes through: a "file" stored as pixels comes back only as
  pixels in a new PNG.

**Kept from revision 2:**
- **Tenant isolation:** the readers check `is_member(p_org)`; the saver is for the company's own admins only.
- **Revocation:** a database switch (`org_branding_switch`, off by default) and the membership check on every call; no
  signed URLs; `private, no-cache` + ETag, `nosniff`, a sandbox CSP; behind `src/proxy.ts`.
- **Serialized updates:** a row lock, re-checks under the lock, stale page versions refused, `logo_version` never
  reused.
- **No client privileges:** none on the tables.
- **Rollback:** switch off first, drop the readers and saver, revoke, verify; keeps the data, repeatable, re-apply
  works with branding still off.

Files:
- `company-branding.migration-draft.sql`: one transaction, with preflight and post-check;
- `company-branding.rollback-draft.sql`: contain, remove access, keep data, verify; repeatable;
- `company-branding.isolation-tests.sh`: runtime checks for a disposable copy only (`mavs_d4_scratch_*` via the local socket, marked `mavs:disposable:d4`; anything else is refused before connecting; nonzero exit on any failed, missing or interrupted check), including direct-RPC and
  direct-write negative controls. Compound checks compare booleans in SQL and expect `yes` (MAVS-V1-D4-HARNESS-003,
  after the first PostgreSQL 16.15 run failed only on `true`/`t` formatting); 59 checks. **Not yet accepted at runtime**;
  each run needs separate authorization;
- `company-branding.seeded-snapshot.sh`: read-only, deterministic, **fail-closed** snapshots of the #49 `seeded`
  database taken before and after a run (MAVS-V1-D4-HARNESS-004). Each snapshot is four files: the raw dump (comments
  included, fixed restrict key), the dump with only its `\restrict` lines normalised, per-table row counts and hashes,
  and a completion marker written last with the hashes of the other three.
  - `take` checks every step: pg_dump's header and "dump complete" trailer, normalisation that changes nothing else,
    a well-formed table file. Only then does it publish. On failure or interruption nothing is left under the snapshot
    names, and the evidence is kept as `seeded.<label>.FAILED-…`.
  - `compare` accepts only complete snapshots matching their markers. It needs a checked `cmp` and valid SHA-256
    digests to agree. Exit 0 UNCHANGED, 1 CHANGED (both kept, `seeded.diff` written), 2 refused or error.
  - **Acceptance gate (MAVS-V1-D4-HARNESS-005):** UNCHANGED needs byte-identical **raw** dumps and byte-identical
    table fingerprints. Both captures use the same pinned `pg_dump` and fixed key. The normalised dump is reported
    as `DIAGNOSTIC` only and never decides the result, because normalisation could hide a line starting with
    `\restrict` inside SQL text. Any raw difference means the run is not accepted: stop and diagnose from the kept files.
  - One take or compare at a time per directory (a lock); nothing is ever overwritten.
  - A runtime run is accepted only with `compare` exit 0.

**What the migration adds:**

| Object | Protection |
|---|---|
| `org_branding` (one row per company) | RLS on with no policies; no privileges for `anon`, `authenticated` or `service_role` (post-check: nobody but the owner holds any). Colour, slogan, `logo_rgba` / `logo_width` / `logo_height` (NULL-safe pixel constraint), `logo_version`, `version`. |
| `org_branding_switch` (one row) | Off by default. Turning it on is a separate approved statement. Same no-privilege rules. |
| `get_org_branding()`, `get_org_logo()` | Security definer, `search_path=''`. Switch on and `is_member` on every call. Settings carry only `has_logo`, never pixels. |
| `set_org_branding()` | Security definer, `search_path=''`. Company admin only, company kinds only. Pixels plus size only. Locks the row, re-checks, version check. |

The **preflight** refuses to run when:
- revision 1 objects exist (the `org-logos` bucket, `org_logos_*` policies);
- any older branding function exists (revision 1 or 2 `set_org_branding`, `org_logo_check`);
- the feature is already applied;
- branding tables exist but are not exactly the revision 3 tables;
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

**Trade-offs accepted:**
- colour-management chunks are ignored, so logos render as sRGB;
- 16-bit images are reduced to 8-bit;
- stored logos are at most 256 x 256;
- JPEG and WebP are refused in V1.

**Evidence so far:** unit tests only (no SQL has been executed):
- `company-branding.media.test.mjs`: decoder against Pillow ground truth and exact built images; negative controls;
  scaling; encoder; database parity;
- `company-branding.access.test.mjs`: route and save, including invalid direct-RPC payloads;
- `company-branding.sql.test.mjs`, and the updated `company-branding*.test.mjs`.

Runtime evidence for revision 3 is pending separate authorization.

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
