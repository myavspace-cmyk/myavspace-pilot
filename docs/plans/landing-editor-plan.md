# Plan: make the whole landing page editable (Content Management > Landing page)

Status: **plan only, for ChatGPT review and founder approval.** Nothing here is built. It depends on PR #44 (landing vision) being approved first.

## Where things stand (checked 2026-12-13)

| Area | Today |
|---|---|
| Storage | `landing_content` (key `home`): one `draft` and one `published` jsonb document. `landing_versions` keeps every publish (3 so far). |
| Workflow | Save draft → **Preview draft** (`/admin/content/landing/preview`) → **Publish** → **Restore** an old version into the draft. Admin access is gated by `admin_can('content')`; every change is audited. |
| Validation | `landing_check()` requires the core sections, caps the document at 60,000 characters, allows only same-site or https links, and only allows pictures from the `site-images` library. **Unknown keys are allowed**, so new sections need no schema change. The live document is 4,225 characters. |
| Editable now | Banner, hero (headline, tagline, body, pictures), pilot note, the 8 account cards, workflow steps, Explore categories and photos, ecosystem, join section and CTA, photo strip, footer, login page. Also **Load suggested copy** with undo. |
| Not editable yet | The positioning line and the new vision sections from #44 (connected intro, pillars, differentiators, future vision, commitment), plus section order. |

## Goal

An admin can change every word, picture, section visibility and section order on the public page, then preview, publish and roll back. This uses the same draft/publish/restore flow, with **no database migration**.

## Content model (jsonb inside the existing draft/published documents)

Add these keys, each optional. A missing key falls back to the built-in default in `src/lib/landing-vision.ts`, which is how `platformOf()` already works:

- `hero.positioning`: the eyebrow line.
- `connected` with `show`, `title`, `body` and `tiles[4]` (`title`, `body`).
- `pillars` with `show`, `title`, `subtitle` and `items[6]` (`key`, `title`, `icon`, `body`, `today`).
- `different` with `show`, `title`, `subtitle` and `items[≤8]` (`problem`, `answer`, `today`, `next`).
- `future` with `show`, `title`, `intro` and `items[≤12]` (`topic`, `title`, `body`).
- `commitment` with `show`, `title`, `body` and `points[≤6]`.
- `order`: an array of section ids. Unknown ids are ignored, and missing sections are added in the default order.

The existing `roles`, `workflow`, `explore`, `join`, `strip`, `ecosystem` and `footer` keys stay as they are.

A normaliser (like `platformOf`) clamps lengths and counts so a bad draft can't break the page. Every field is rendered as text, never as HTML.

## Editor (`/admin/content/landing`)

1. **Sections panel.** Lists every section with a Show toggle and Move up / Move down buttons; this writes `order` and `*.show`. There's no drag-and-drop in v1 (it's more accessible and simpler to test).
2. **Section forms**, one fieldset per section, using the same patterns as today's account cards and workflow steps:
   - hero: positioning and headlines (the 40-character limit stays);
   - section headings and descriptions;
   - the six pillars, with icon chosen from the existing set;
   - the account cards' benefits (already editable);
   - the differentiators (Today / Next);
   - the lifecycle (already editable);
   - future capabilities;
   - the commitment points;
   - calls to action (join CTA label, link and hero buttons).
3. **Photography** uses the existing `SiteImageInput` and site-images library (hero, Explore, strip). The existing hero, Explore and strip photo fields stay as they are; v1 adds no new photo slots.
4. **Draft, preview, publish and rollback** stay as today. One addition: a "What changed" summary before **Publish** (section names whose content differs between the draft and published versions), computed in the app.
5. **Load suggested copy** gains the vision defaults, so an admin can start from the approved copy. Undo is kept.

## Honesty safeguards (kept from #44)

- **Future section:** only the future section can describe capabilities that aren't built. Its introduction is required (it can be edited, but not emptied), and the section's title stays visible whenever it is shown.
- **Today lines:** the editor warns, without blocking, when a pillar or differentiator "Today" line uses a term reserved for future items (offline, marketplace, AI, payments, analytics…). Admins can still publish, but the warning is recorded in the audit.
- **Tests:** they keep the published defaults honest, as in #44.

## Database: none expected

`landing_check()` already accepts the new keys, and the 60,000-character cap leaves plenty of room (a fully expanded page is about 20,000 characters). Two optional hardening changes would each need **separate review and approval**:

- per-section count caps inside `landing_check()` for the new arrays. The app normaliser already enforces these;
- raising the version list in `admin_landing()` beyond the last 20.

## Testing

- Render tests for every new section: defaults, edited, hidden and reordered, plus HTML escaping.
- An editor round-trip test (save → load → same values) for each section.
- Tests for publish and restore with the new keys, and for an old version without them (it must render with defaults).
- The honesty-warning test.
- Screenshot QA at 390, 820 and 1366 px with the existing tool.

## Work breakdown (one PR, about 2–3 days, behind no flag because it's admin-only)

1. Normaliser and defaults for the new keys, plus `order`.
2. Landing renders from the normalised content in that order.
3. Editor fieldsets and the sections panel.
4. The "What changed" summary.
5. Tests and screenshots.

## Risks

- **A long editor form.** Mitigation: collapsible fieldsets and jump links per section.
- **An admin publishes a future capability as available.** Mitigation: the warning and audit above, plus the review step.
- **Old versions lack the new keys.** Mitigation: defaults fill them in, which the tests above cover.
