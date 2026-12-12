# Proposal 4: Consistent MyAVSpace branding, with company and personal color overrides

**Status:** proposal only. This is a **global theme change** plus database columns, so it needs separate founder approval.

## Current state (verified in code)
- **One app-wide theme:** `src/app/demo.css` sets `--pri:#7a12c9` in light mode and `#9333ea` in dark. There are **no per-company colors today**: "company branding" means the shared app theme.
- **The brand is `#8208C9`.** The freelancer views (`fhome.css`, `fx.css`) use it as scoped tokens. The production views (`phome.css`, `pd.css`) keep `--pri`. The landing page uses `#8208C9`.
- **Corners are mixed:** globals use `--r-btn` and some components use 8 to 12px radii. The freelancer and production scopes force 4px.
- **Theme choice:** light, dark or system, stored in the `theme` cookie and applied with `data-app-theme`.

## Goals
1. **One brand system:**
   - `#8208C9` as `--brand`, with black, white and dark gray;
   - 4px corners everywhere;
   - Merriweather headings and Inter body;
   - the same tokens in every view, so the scoped `.fx` and `.pd` rules can be deleted.
2. **Company accent override:** a company admin may pick an **accent color** for their workspace's primary actions and highlights. MyAVSpace identity stays fixed: logo, sidebar and brand surfaces.
3. **Personal override:** a member may choose an accent for their own view, or "use my company's".
4. **Accessibility is enforced:** an override is accepted only if it meets WCAG AA contrast against the surfaces it's used on, in both light and dark. Otherwise the closest passing shade is used, or the color is rejected.

## Design
- **Tokens:** one file, `src/app/tokens.css`.
  - `--brand`, `--brand-ink`, `--brand-soft`, `--accent`, `--accent-ink`, `--accent-on`, `--r: 4px`, the type scale, and light and dark sets.
  - `--pri` becomes an alias of `--accent` during migration, so existing CSS keeps working.
- **Resolution order:** personal accent, then company accent (the active workspace's, see Proposal 3), then `--brand`.
  - The server computes the final colors once per request and writes them as inline CSS variables on `<html>`. There is no flash and no client JavaScript.
- **Contrast check:** a small server-side function computes WCAG relative luminance. For each mode it derives:
  - `accent-ink` (text on the surface, 4.5:1);
  - `accent-on` (text on accent buttons, 4.5:1);
  - `accent-soft`.

  Inputs that can't reach 3:1 for UI components are rejected with a clear message in Settings. Unit tests cover the math.
- **Database (approval required):**
  ```sql
  alter table public.orgs add column accent_color text check (accent_color ~ '^#[0-9a-fA-F]{6}$');
  alter table public.profiles add column accent_color text check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
    add column accent_source text not null default 'company' check (accent_source in ('company','personal','brand'));
  ```
  - Company accent: written by company admins through a `security definer` function `set_org_accent(org, color)` that checks the caller is an `admin` in `memberships` for that org (as Team & invites does).
  - Personal accent: written by the user, under the existing profile update rule.
- **Settings UI:**
  - Company → Branding: color picker and a live preview of buttons, chips and a card in light and dark, with the contrast result.
  - My settings → Appearance: "Use my company's color", "MyAVSpace purple" or "Custom".
- **Rollout:**
  1. Phase A, approved separately: tokens and the 4px and type unification with **no overrides**. Visual change only; scoped styles removed.
  2. Phase B: the override columns and UI behind Feature Management (`brand_overrides`).

**Rollback:** Phase A is a code revert. Phase B: switch the feature off and the columns are ignored.

## Tests
- Contrast-math unit tests, including known AA pass and fail pairs.
- Real-render tests showing every view uses tokens, with no hard-coded `#8208C9` outside `tokens.css`.
- Screenshot QA across roles in light and dark.
- RLS tests: only company admins set the company accent, and a user sets only their own.

## Open questions
1. Should company accents also show to **other** companies on shared shows, or only inside that company's workspace? Recommended: own workspace only.
2. Should freelancers get personal accents in the pilot, or company accents only?

## Effort
- Phase A: 2 to 3 days.
- Phase B: 2 to 3 days.
