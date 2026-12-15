# Proposal: portable professional profiles (database part)

**Status:** for review. **Nothing is applied.**

## Already built (audit, 2026-12-15)
- **`pro_profile(p_slug, p_as)`:** the public, self and admin views, with `booked` / `completed` counts from real bookings, ratings from crew companies (`crew_reviews`, moderated), positions, skills, experience (self-reported), portfolio, availability and certifications (`user_certifications`, verified by admins, with expiry).
- **Privacy:** `pro_set_privacy` and the public `/p/<slug>` page.
- **Requirement checks:** `meets_position_requirements` uses verified certifications only.

## Why these need schema
Other companies can't read a person's bookings (offers RLS), and that's correct. Anything "verified" that travels with the profile must therefore come from the profile function (`security definer`) under the person's own opt-in.

## Proposed
1. **Verified work list (opt-in):** `profile_verified_work (user_id, offer_id, show_client boolean default false, visible boolean default false)`.
   - The person picks which completed bookings to show: confirmed, with approved worked hours, and the show ended.
   - `pro_profile` returns the chosen ones as position, month/year, city and labor company, plus the production company **only if** `show_client`. Planner and client names are never shown.
   - A booking is "verified" only if it has approved hours. Self-reported experience stays labelled as self-reported.
2. **Professional references:** `profile_references (id, user_id, name, company, relationship, contact_email, consented_at, visible)`.
   - The reference must confirm by email link before appearing (`consented_at`).
   - Contact details are **never** public: viewers see name, company and relationship, and companies can request contact through the app, which the person approves.
3. **Privacy-controlled sharing links:** `profile_share_links (id, user_id, token_hash, scope jsonb, expires_at, revoked_at, created_at, last_used_at)`.
   - Scope chooses what a link reveals (for example certifications and verified work, but not availability).
   - Only the token's hash is stored. Links expire (default 14 days, max 90) and can be revoked.
   - `pro_profile` accepts a share token and applies its scope. Use is logged.

## Permissions and verification
- Only the person writes their own rows (RPCs). Admins can hide abusive references. No new reads of other people's bookings.
- Isolated rebuild (#49) with RLS tests (another user can't list or see unconsented references; expired or revoked links return nothing). Plus a token brute-force consideration: long random tokens, rate-limited lookups.

## Sharing: QR codes and downloadable résumés
**Already built (no change needed):**
- **QR code:** `src/app/pro/client.tsx`, `qrSvg`. It is generated in the browser with no third-party service, and it encodes the public `/p/<slug>` link only. It sits behind the `share_tools` paid option.
- **Downloadable PDF:** `/pro/<slug>/print`. It calls `pro_profile` with `p_as: null`, the **public view**, so a downloaded PDF can never show more than the public page.
- **Uploaded résumé:** `profiles.resume_path`, PDF only, owner-managed.

**Proposed, with item 3 (share links):**
- **Link-scoped QR and PDF.** A QR code or PDF can be made from a share link instead of the public slug. It encodes `/p/<slug>?k=<token>` and inherits that link's scope, expiry and revocation.
  - Revoking the link makes every printed QR code for it stop working.
  - The PDF shows "Shared link, expires <date>" in its footer.
  - The token is never put into analytics, and pages opened with a token send `Referrer-Policy: no-referrer`.
- **Generated résumé.** A "Download résumé" option renders the chosen scope: positions, skills, certifications (verified marked), verified work (opt-in items only), and references (name, company and relationship only).
  - It is the same renderer as `/print`, with **no new data source**.
  - The uploaded PDF stays separate and is labeled "provided by <name>, not verified".

## What a profile never discloses
These rules hold for the public page, share links, QR codes, PDF and résumé alike. They are enforced in `pro_profile`, not in page code.

| Never shown | How |
|---|---|
| Event names, venues and exact dates of bookings | Verified work returns position, month/year, city and labor company only. `events.name` and `venue` are not selected. |
| Client (planner) identity | Never returned. The production company is returned only when the person sets `show_client` **and** that company hasn't marked the event confidential. |
| Rates, pay, hours billed, invoices | `offer_pay`, `labor_bill_rates`, `worked_hours` amounts and invoices are not read by `pro_profile` at all. Verification checks only that approved hours *exist*. |
| Internal records | Notes, change orders, run of show, crew lists, call sheets, reviews written *by* the person, and review text still awaiting moderation are not read. |
| Other crew | Names of people on the same booking are never shown. |
| Reference contact details | Never returned (item 2). |

**Proposed:**
- **Confidential events** (draft: [confidential-events.draft.sql](confidential-events.draft.sql), owner decision 6): each enabling company (production and/or planner) holds its own restriction and is the only one that can lift it, with a reason. The show stays confidential while any restriction remains. Offline copies are off by default and allowed only when every restricting company agrees. There's an append-only log, and redaction in open gigs, email, offline copies, bulletin, reports, ads and signed URLs. For verified work, a confidential show appears as "Confidential client". When it's on, a verified-work item for that event shows only the position, year and "Confidential client". The labor company and city are hidden too, and `show_client` is ignored.
- **Self-entered portfolio warning.** Portfolio items and uploaded résumés are free text the person writes. The editor shows "Don't name clients or events you're not allowed to share", and nothing is auto-filled from bookings.
- **Isolated tests (#49), after approval:**
  - a confidential event never leaks its name, client or city through any view or link scope;
  - no view returns any rate or amount field (schema check on the function's output keys);
  - a revoked or expired token returns the same response as a bad token (no oracle).
