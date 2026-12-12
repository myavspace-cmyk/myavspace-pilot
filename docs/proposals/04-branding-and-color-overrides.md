# Proposal 4: Unified branding and custom colors (revision 3)

**Product:** approved by the founder. **Technical:** this revision is submitted for safeguard review.

Nothing is implemented. The work is split into two separately reviewed phases. Common rules: [00-common-safeguards.md](00-common-safeguards.md).

## Current state (verified)
- **One app theme:** `demo.css` sets `--pri:#7a12c9` in light mode and `#9333ea` in dark. **There are no per-company colors today.**
- **Brand `#8208C9`** is used in the scoped freelancer views (`fhome.css`, `fx.css`) and the landing page.
- **Production views** (`phome.css`, `pd.css`) keep `--pri`.
- **Corners are mixed** (`--r-btn`, 8 to 12px in places); the scoped views force 4px.
- **Theme mode:** light, dark or system, from the `theme` cookie and `data-app-theme`.

## Phase A: tokens only (no database, no flag, no overrides)
- **New `src/app/tokens.css`** is the single source of truth:
  - `--brand:#8208C9`, plus derived `--brand-ink` (purple text that passes on each surface), `--brand-soft` and `--brand-hover`;
  - neutrals: black, white and dark grays;
  - `--accent` (equal to `--brand` in Phase A), `--accent-ink`, `--accent-on`;
  - `--r:4px` and `--focus`;
  - type: **Merriweather** headings and Inter body.
  - Both light and dark sets, keyed to `data-app-theme` and `prefers-color-scheme` as today.
- **Migration:**
  - `--pri` becomes an alias of `--accent`, so existing CSS keeps working;
  - every hard-coded radius becomes `var(--r)`;
  - the scoped `.fx`, `.fh`, `.ph` and `.pd` rules collapse into the shared tokens.
- **Preserved:** the logo files and their placement (the logo is never recolored), 4px corners, Merriweather, and focus outlines.
- **Contrast verified in both modes:** the build runs `scripts/contrast-check.mjs`, which fails on any token pair below:
  - 4.5:1 for text;
  - 3:1 for UI components and focus rings.

  It covers text on card, panel and sidebar backgrounds, accent-ink on surfaces, and on-accent text on accent.
- **QA:** a screenshot matrix across every role's main pages in light and dark (the existing rendered-HTML checks), plus a test that brand and other hex colors appear only in `tokens.css` (with an allow-list for the landing page's own palette).
- **Rollback:** a code revert. No data is involved.

## Phase B: company and personal accent overrides (database; flag `brand_overrides`, shipped `off`)
### Precedence (explicit)
```
effective accent = personal accent      if profiles.accent_source = 'personal' and the personal color is valid
                 → company accent       if accent_source = 'company' and the ACTIVE workspace's org has a valid color
                 → MyAVSpace brand #8208C9 (always the fallback; accent_source = 'brand' forces it)
```
- **What overrides affect:** primary buttons, active navigation, focus ring, links and highlights.
- **What overrides never affect:** the logo, the sidebar and brand surfaces, status colors (red, amber, green), the public landing page, MAVS Admin, and emails.
- **Company colors stay in their own workspace.** One company's color never shows to another company on a shared show; viewers always see their own resolution.

### Database design (migration `2026121xxxxxxx_brand_overrides.sql`, not applied)
```sql
alter table public.orgs add column accent_color text check (accent_color ~ '^#[0-9A-F]{6}$');           -- normalized upper-case hex only
alter table public.profiles add column accent_color text check (accent_color ~ '^#[0-9A-F]{6}$'),
  add column accent_source text not null default 'company' check (accent_source in ('brand','company','personal'));
revoke update (accent_color) on public.orgs from authenticated;                                          -- only the RPCs may change these
revoke update (accent_color, accent_source) on public.profiles from authenticated;
insert into public.feature_flags (key, name, description, routes, status) values ('brand_overrides','Custom colors','Company and personal accent colors','{}','off');

create or replace function public.set_org_accent(p_org uuid, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in'; end if;
  if not public.feature_enabled('brand_overrides', auth.uid()) then raise exception 'Feature is off'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'admin')
    then raise exception 'Only a company admin can change its color'; end if;                       -- admin-only org changes
  if p_color is not null and (upper(p_color) !~ '^#[0-9A-F]{6}$' or not public.accent_passes(upper(p_color)))
    then raise exception 'Use a 6-digit hex color that stays readable in light and dark mode'; end if;
  update public.orgs set accent_color = upper(p_color) where id = p_org;
  insert into public.activity (event_id, actor, action, detail) values (null, auth.uid(), 'Company color changed', coalesce(upper(p_color), 'brand default'));  -- audit, same transaction
end $$;

create or replace function public.set_my_accent(p_source text, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in'; end if;
  if not public.feature_enabled('brand_overrides', auth.uid()) then raise exception 'Feature is off'; end if;
  if p_source not in ('brand','company','personal') then raise exception 'Bad choice'; end if;
  if p_color is not null and (upper(p_color) !~ '^#[0-9A-F]{6}$' or not public.accent_passes(upper(p_color)))
    then raise exception 'Use a 6-digit hex color that stays readable in light and dark mode'; end if;
  update public.profiles set accent_source = p_source, accent_color = upper(p_color) where id = auth.uid();   -- self-only
end $$;
revoke execute on function public.set_org_accent(uuid, text), public.set_my_accent(text, text) from public, anon;
grant execute on function public.set_org_accent(uuid, text), public.set_my_accent(text, text) to authenticated;
-- public.accent_passes(text): immutable SQL port of the WCAG luminance check below (no client grant needed beyond use inside the RPCs).
```

### Contrast enforcement (server, both modes)
- Implemented in `src/lib/contrast.ts` with pure WCAG 2.1 relative-luminance math, unit-tested, and **mirrored in SQL** (`accent_passes`), so the database rejects bad colors even through the API. A shared test vector file keeps the TypeScript and SQL versions in agreement.
- **The input must reach at least 3:1** against **both** the light card surface and the dark card surface, after the algorithm adjusts lightness by up to ±25% in OKLCH. Otherwise it's rejected: "This color can't be made readable in both light and dark mode. Try a darker or more saturated color."
- For each mode, three colors are derived from the input:
  - `accent` (for UI components, 3:1);
  - `accent-ink` (text on surfaces, 4.5:1);
  - `accent-on` (text on the accent: white or near-black, whichever passes 4.5:1).
- The server computes these per request and writes them as inline CSS variables on `<html>` (no client JavaScript, no flash). The values come from validated hex in the database and are re-serialized by our code: there is no string injection into CSS.

### Permission matrix
| Action | Who | Enforcement |
|---|---|---|
| Set or clear a company accent | admins of that company only | RPC membership and role check; column update revoked |
| Set own accent or source | the user, for themselves only | RPC uses `auth.uid()`; column update revoked |
| See a company accent | members viewing in that company's workspace (Proposal 3) | server-side resolution only |
| Change brand tokens | code changes only (reviewed PRs) | not editable in the app |
| Flag off | nobody; everyone sees the brand | RPCs and resolver check the flag |

### Testing
- **Unit:** contrast math with known WCAG pairs; `#8208C9` passes in both modes; yellow `#FFFF00` and near-white are rejected; derivation is deterministic; the TypeScript and SQL versions agree on the shared vectors.
- **SQL, with negatives:**
  - a non-admin member, an admin of another company, and an anonymous caller can't set a company color;
  - a user can't set another user's color;
  - lowercase input is normalized;
  - 3-digit, `rgb()`, `url(…)`, `;}` and injection strings are rejected;
  - direct `update orgs set accent_color` and `update profiles set accent_color` are denied;
  - with the flag off, both RPCs fail.
- **Render:** resolution order for each source; a dual-role user switching workspaces sees each company's accent only there; the logo, status colors, landing page and admin are unchanged.

## Rollback
- **Phase A:** a code revert.
- **Phase B:**
  1. flag `off`, after which everyone resolves to the brand;
  2. revert the code;
  3. the rollback migration drops the RPCs, `accent_passes`, the three columns and the flag row, and restores the column grants.

## Resource usage
- No storage and no new services.
- One extra lookup of profile and active-org color per request; it can be folded into the existing profile query.
- Engineering: Phase A about 2 to 3 days; Phase B about 2 to 3 days.

## Revision 3 (answers to comment 7655140857; supersedes earlier sections where they differ)
- **Explicit source precedence, including a brand override:**
  - `accent_source` is chosen by the user:
    - `brand` always uses `#8208C9`, ignoring company and personal colors;
    - `company` uses the active workspace's company color if valid, otherwise the brand;
    - `personal` uses their own color if valid, otherwise the company color if valid, otherwise the brand.
  - A company can't force its color over a user's `brand` or `personal` choice.
  - **MAVS Admin, the landing page, emails, status colors and the logo always use the brand,** regardless of source.
- **Server and SQL parity:**
  - one test-vector file (`tests/fixtures/contrast-vectors.json`, about 200 colors with expected pass or fail and derived values) is checked against both `src/lib/contrast.ts` (unit tests) and `public.accent_passes` (SQL test in the dry-run);
  - any disagreement fails CI;
  - the SQL function is `immutable` and `parallel safe`.
- **Direct-write bypass tests:** as `authenticated`, each of these is denied:
  - `update orgs set accent_color`;
  - `update profiles set accent_color` and `accent_source`, **including on the user's own row**, because the column privileges are revoked even though the row policy `profiles_update_self` exists;
  - writes through PostgREST `PATCH`;
  - `insert … on conflict do update` on these columns.

  A positive test shows the RPCs still work. Existing profile edits (name, city and so on) keep working; a regression test covers them.
- **Phase A is accepted for draft development** after the role redesigns are integrated, as code only on a `claude/` branch, with no database change and no live release yet.
