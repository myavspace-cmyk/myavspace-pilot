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
