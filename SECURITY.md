# MAVS Admin security

Platform administrators ("MAVS Admins") are separate from company admins inside customer workspaces. This file covers the platform level.

## How admin access works

- **Dedicated sign-in:** `/mavs-admin/login`. Signing in through the member page (`/login`) never opens the admin area. Every `/admin/*` page, and every admin database function, needs an admin session started from the admin sign-in.
- **No public registration:** there's no admin sign-up. A Super Admin creates an invite in the Security Center (`/admin/security`) and sends the one-time link themselves. The link expires in 7 days, and the database stores only its hash.
- **Roles:** MAVS Super Admin (everything, plus administrators and security), Account Admin (sign-ups, approvals, account info, blocking), Billing Admin (plans and memberships), Content Admin (positions, quizzes, study materials, gear, evaluation requirements) and Support Admin (view accounts for authorized inquiries). A Super Admin can tick extra permissions per person.
- **Two-step sign-in (MFA):** Supabase Auth TOTP (authenticator app). An admin with an authenticator must reach AAL2. When "Require for all admins" is on, admins without one must set it up before entering. Supabase passkeys are still experimental, so they're not enabled yet; add them when Supabase marks them stable.
- **Verified email required:** unconfirmed emails can't enter the admin area or accept invites.
- **Lockout:** 5 failed admin sign-ins for one email from one address, or 20 from one address, pause sign-in there for 15 minutes. Supabase Auth's own rate limits also apply.
- **Sessions:** an admin session locks after 15 minutes without activity (unlock with an authenticator code or the password) and ends 8 hours after sign-in. Super Admins can see and end any admin's sessions, or sign them out of all devices.
- **Fresh sign-in for sensitive actions:** blocking, suspending, approval changes, plan changes, the auto-approve setting, and all administrator and security changes need a password or authenticator check within the last 10 minutes.
- **Immediate denial:** every request re-reads the admin's membership, role, permissions, block and suspension status, email confirmation and the auth session row (including its AAL) from the database. Nothing is taken from user metadata or cached JWT claims, so revoking or blocking takes effect on the next request.
- **Last Super Admin:** a database trigger refuses to demote, revoke or delete the last active Super Admin. Super Admins can't change their own role or revoke themselves.
- **Audit log:** `public.admin_audit` records every admin change to accounts, plans, settings, positions, quizzes, study material, gear, administrators and invites, plus session, MFA and recovery actions. Each record holds who, what, the record, before and after values (secrets removed), the time, the reason, the session, the AAL and the IP. A trigger refuses updates, deletes and truncation. App roles can't read the table directly; only Super Admins can, through the Security Center.
- **Alerts:** new-device admin sign-ins, password or email changes on admin accounts, repeated failed sign-ins, new administrators, authenticator resets and emergency recovery. They show in the Security Center. Email delivery is pending Resend setup.

## Recovery

- **Lost phone:** another Super Admin uses "Reset authenticator" (a reason is required and recorded). The admin sets up a new authenticator at their next sign-in.
- **Forgotten password:** a password reset email gets the person back into their *member* account only. Because their authenticator is still required, it can't open the admin area by itself.
- **Emergency (break glass):** only if the only Super Admin has lost access. The Supabase project owner signs in to the Supabase dashboard (protect that account with its own 2FA), opens the SQL editor, and runs:

  ```sql
  select public.emergency_admin_recovery('<their verified sign-in email>', '<why, at least 10 characters>');
  ```

  This makes that account a Super Admin, removes its authenticators, signs it out everywhere, writes an audit record and raises an alert. No app user or API key can run this function. Then sign in at `/mavs-admin/login` and set up a new authenticator.
- Encourage every admin to add their authenticator key to a second device or a password manager when setting it up.

## Rollback

`supabase/rollback/20261207200000_admin_security_rollback.sql` restores the previous single-flag admin model (current active admins keep admin rights) and the original function bodies. The migration saved those bodies in `public.rollback_admin_security`. The audit log is kept, renamed to `admin_audit_archive`. After running it, revert the app commit and redeploy.

## Known limits (pilot)

- Security alerts aren't emailed until Resend is configured.
- The admin sign-in lockout counts attempts at the admin page. Someone calling Supabase Auth directly is limited by Supabase's own per-IP rate limits instead. MFA stops a guessed password from being enough.
- The idle lock is enforced on each admin request and by the page timer. An already-loaded admin page stays visible until the timer fires.
- The Supabase project owner (dashboard and database owner) sits outside the app's controls by design. Keep that login to the fewest people, with 2FA on.
- Turn on leaked-password protection in Supabase Auth (Dashboard → Authentication → Settings).

## Content security policy (MAVS_CSP)
- **Code:** `src/lib/csp.ts` (policy and report sanitizer), `src/proxy.ts` (per-request nonce and headers), `src/app/api/csp-report` (violation reports).
- **Setting:** `MAVS_CSP` is `off` (default), `report-only` or `enforce`. Changing it is a deployment configuration change and needs owner approval.
- **Policy:**
  - scripts: `'self'` plus a per-request nonce and `'strict-dynamic'`, with no `unsafe-inline` (`unsafe-eval` in local development only);
  - styles: `'unsafe-inline'`, because React style attributes can't carry a nonce;
  - images and media: any https (advertiser creatives);
  - connections: self and the Supabase project;
  - frames: YouTube-nocookie and Vimeo;
  - `object-src 'none'`, `frame-ancestors 'none'`, `base-uri` and `form-action` self.
- **Reports:** reduced to directive, blocked origin, page path and disposition, and logged. Query strings, fragments and samples are dropped; nothing is stored.
- **Rollout:**
  1. `report-only` on a Preview deployment: sign in as each role and walk the main pages.
  2. `report-only` in Production for about a week, reviewing `[csp]` runtime log lines.
  3. Fix or allow-list what's legitimate.
  4. `enforce` on Preview, then Production.

  Offline show-day access (#57) is not activated until the policy is enforced.
- **Check in step 1:** that Next.js applies the nonce to its scripts in report-only mode (the nonce is passed on the request headers). Statically rendered pages can't carry a per-request nonce, so any static route will show up in the reports and must be made dynamic before enforcement.
