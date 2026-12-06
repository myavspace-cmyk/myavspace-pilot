# MyAVSpace pilot: security review (Phase 5)

Done by Claude on Dec 6, 2026, against the live pilot database (Supabase project vfegzpurhlsdansctrpl) and the app code on main.
Every test ran as the fictional pilot accounts inside transactions that were rolled back, so no data changed.

## Verdict

The access rules are in good shape for real customers. Nobody saw anything they shouldn't in any test, and nobody could change
anything they shouldn't. One defense-in-depth fix was applied (table privileges). A short list of settings must change before real
data goes in (see "Before real customers").

## What was checked

1. **Every table has row level security on**, with policies only for signed-in users. Signed-out visitors have no policies at all.
2. **No direct writes.** Every insert, update and delete goes through security-definer functions that check the caller. The only
   direct write the app makes is recording an uploaded show file (`event_files`), and its policy requires the uploader to be on that
   show as planner, production or labor.
3. **Every security-definer function** sets `search_path = ''` (no search-path hijacking).
4. **Storage:** both buckets (`event-files`, `cert-docs`) are private. Files are read through short-lived signed links, and the
   storage policies check who is on the show, or whose certification it is.
5. **No secret keys in the app.** The app only uses the public anon key; there is no service-role key in the code or the repo.
   The shared test password is not in the repo or its history.

## Who can see what (tested)

Each fictional account counted the rows it can see in every sensitive table, then tried to read through every read function
with other companies' shows and IDs.

| Account | Result |
|---|---|
| Casey, planner at another company (outsider) | Sees only Summit Ridge's own show. Every read function returned nothing for Brightline or Coastline shows. |
| Avery, planner | Sees her shows, quotes, invoices and the confirmed crew names. No crew phone numbers, no pay rates, no gear, no rentals, no labor invoices, no rate cards. |
| Riley, production admin | Sees Brightline's shows, gear, rentals, crew phones and the labor invoice sent to Brightline. Not Coastline's rate card or pay. |
| Taylor, labor admin | Sees Coastline's crew, pay, hours, rate card and its own invoices. No gear, no rentals, no planner invoices. |
| Jordan and Sam, freelancers | See only their own shows, offers, pay and hours. No other people's phones. |
| Jamie, MyAVSpace admin | Sees nothing of the companies' shows (admin rights are for the directory and suggestions only). |

Nobody can see anyone else's notifications, tasks or private notes. Shared show notes reach only the author's own company.

## Who can do what (tested)

Every action function was called as Casey, Avery, Jordan and Taylor, aimed at another company's show, quote, offer, gear and invoice.
Everything was refused except actions that are theirs to take:
- anyone: their own profile, positions, directory listing, notifications, plan
- Avery: requesting a change on her own show, requesting quotes from listed companies
- Taylor: changing a call time for Coastline's own crew
- Jordan: correcting check-in as the show's check-in lead

Direct table writes (adding yourself to a company, editing companies, pay or your profile outside the app) were refused for everyone.

## Fixed during the review

`20261206160000_security_tighten_grants.sql`: signed-out visitors had leftover table privileges and signed-in users had leftover
write privileges on most tables. Row level security already blocked them, so nothing was exposed, but they are now removed, and
new tables no longer get them by default. **For new tables, keep granting SELECT to authenticated explicitly** (every migration
already does), and keep writes in security-definer functions.

## Before real customers (not done; needs Kevin or a decision)

1. **Turn on leaked-password protection** in Supabase (Authentication > Settings). It's the one warning the Supabase advisor shows.
2. **Turn off the pilot testing switches** in `pilot_settings`: `allow_early_hours` and `allow_early_checkin` are both `true`
   so testers can enter hours and check in before a shift.
3. **Retire the shared test accounts.** All seven use one password that has been sent by email (including in a subject line).
   Remove their memberships or change the password before any real company joins, and never mix them with real companies' shows.
4. **Custom email sender** (Resend or similar) before inviting more people; Supabase's built-in sender is rate-limited.
5. **Clear or archive the fictional data** (QA shows, demo shows, the QA rental and labor invoice) when switching to real companies.
6. **Billing stays off** (`BILLING_ENABLED` is forced false in `src/lib/env.ts`) until the payment account is set up.

## How to re-run

The role tests are SQL blocks that set `request.jwt.claims` to each fictional account and end with `rollback`. The Phase 3 and 4
checks are in `supabase/tests/phase3_rental_check.sql` and `supabase/tests/phase4_check.sql`; run them after any change to access rules.
