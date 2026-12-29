# Test accounts for admins

Owner decisions (Issue #12, 2026-12-28): sample accounts (not real people's accounts), logged but no notices,
Super Admins and admins with the Support permission. Switch: `test_accounts` in `MAVS_FEATURES` (off).

## What it is
- One sample account per workstation: Freelancers, Staff, Labor Providers, Production, Labor Department, Event Planners.
- In three sample companies: Test Production Co, Test Labor Co, Test Event Planners.
- Admin → Test accounts lists them. "Switch to …" signs the admin out and into the sample account.
  - A banner shows while in it.
  - "Back to my account" signs out; then sign in as yourself.

## Safety
- **Who can do what**
  - Setup: Super Admin only, with a fresh sign-in.
  - Switch: Super Admin or the Support permission, with a fresh sign-in.
  - Both are written to the admin audit log.
- **Real accounts are untouched.** Only the six catalog addresses can ever be signed in to, and the edge function checks the address pattern too.
- **The service key never reaches the website.** It stays inside Supabase, in the `test-accounts` edge function, which first checks the caller with the caller's own session.
- **Hidden from real people**
  - Sample companies are unlisted.
  - Sample people are not discoverable.
  - Sample jobs, classes, posts and gigs are hidden from real accounts: restrictive policies, plus filters on `open_gigs` and `list_classes`.
  - Email to sample accounts is skipped.
- **Sample accounts have no password** and use reserved `@example.com` addresses.

## Release (each step needs owner approval)
1. Merge.
2. Apply `20261230020000_test_accounts.sql`, using the guarded method.
3. Deploy the `test-accounts` edge function with verify_jwt **on**.
4. Add `test_accounts` to `MAVS_FEATURES` and redeploy.
5. As Super Admin: Admin → Test accounts → **Set up test accounts**. This creates the six accounts.

## Rollback
- Remove the switch. The page, menu entry and banner disappear.
- Optionally undeploy the edge function.
- The sample accounts remain and can be removed later.

## Tests
- `tests/unit/test-accounts.test.mjs`
- `tests/db/test-accounts/run.sh`: 31 checks.

Also in this PR: `tests/unit/email-verification.test.mjs` no longer requires #147's migration to be the newest file. That assertion made `main`'s CI fail once later migrations existed.
