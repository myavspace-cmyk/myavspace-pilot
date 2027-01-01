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

## Auto logout after inactivity (every account)

- **Setting:** Settings > Auto logout after inactivity: 15 minutes, 30 minutes, 1 hour, 4 hours or Off. It's kept on the device, per account, in cookies only the server can read (no database change). Members start on Off.
- **Administrators:** Off isn't offered or accepted. 4 hours applies until they choose. This is in addition to the admin rules above: the 15-minute lock, 8-hour limit, two-step sign-in and fresh sign-in for sensitive actions are unchanged, and continuing a session never satisfies them.
- **Enforcement:** the proxy (`src/proxy.ts`) checks every request against the server's own clock and ends that one session in Supabase Auth; the person then signs in normally. The page timer (`src/app/AutoLogout.tsx`) does the same on time while a page is open. Activity is recorded at most once a minute, and background requests don't count.
- **Reopening:** with a valid session, "You're still logged in" offers Continue session (no password) or Log out. It is a convenience prompt, not an access check.
- **Limits:** the setting belongs to the browser, so someone who controls that browser can clear it. It is not an organization policy.
- **Tests:** `tests/unit/auto-logout.test.mjs` and `tests/browser/auto-logout-check.mjs`.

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

`supabase/rollback/20261207201829_admin_security_rollback.sql` restores the previous single-flag admin model (current active admins keep admin rights) and the original function bodies. The migration saved those bodies in `public.rollback_admin_security`. The audit log is kept, renamed to `admin_audit_archive`. After running it, revert the app commit and redeploy.

## Known limits (pilot)

- Security alerts aren't emailed until Resend is configured.
- The admin sign-in lockout counts attempts at the admin page. Someone calling Supabase Auth directly is limited by Supabase's own per-IP rate limits instead. MFA stops a guessed password from being enough.
- The idle lock is enforced on each admin request and by the page timer. An already-loaded admin page stays visible until the timer fires.
- The Supabase project owner (dashboard and database owner) sits outside the app's controls by design. Keep that login to the fewest people, with 2FA on.
- Turn on leaked-password protection in Supabase Auth (Dashboard → Authentication → Settings).

## Content security policy (MAVS_CSP)
- **Code:** `src/lib/csp.ts` (policy, report sanitizer, limits), `src/proxy.ts` (per-request nonce and headers), `src/app/api/csp-report` (violation reports), `tests/browser/csp-check.mjs` (browser verification).
- **Settings:**
  - `MAVS_CSP`: `off` (default), `report-only` or `enforce`.
  - `MAVS_CSP_MEDIA_HOSTS`: optional comma-separated list of exact https origins for advertiser media.

  Changing either is a deployment configuration change and needs owner approval.

### Policy and documented exceptions
| Directive | Sources | Why |
|---|---|---|
| script-src | `'self'`, per-request nonce, `'strict-dynamic'` (`'unsafe-eval'` in local development only) | Next.js 16.4.6 reads the nonce from the `Content-Security-Policy` request header, falling back to `-Report-Only` (`get-script-nonce-from-header.tsx`, verified at the source), and nonces its scripts. All 109 routes are dynamic (CI build output), so every page gets a fresh nonce. |
| style-src | `'self'`, **`'unsafe-inline'`**, fonts.googleapis.com | **Exception:** about 930 React `style` attributes can't carry a nonce. Removing it needs a refactor to CSS classes (backlog). Lower risk than script injection. |
| font-src | `'self'`, fonts.gstatic.com, `data:` | Google Fonts in the root layout and sign-in pages |
| img-src | `'self'`, `data:`, `blob:`, the Supabase project, approved media hosts | Uploads and signed/public storage URLs live on the Supabase project. `data:` is for the MFA QR code; `blob:` for upload previews. **No blanket `https:`**: no stored creative or site image uses an outside host (checked read-only, 2026-12-14). |
| media-src | `'self'`, `blob:`, the Supabase project, approved media hosts | Uploaded ad and portfolio videos |
| connect-src | `'self'`, the Supabase project (https and wss) | Browser uploads to storage; auth |
| frame-src | youtube-nocookie.com, player.vimeo.com | Study-guide video embeds |
| form-action | `'self'`, the Supabase project, accounts.google.com, appleid.apple.com, login.microsoftonline.com, login.live.com | **Exception:** OAuth sign-in posts to the app, which redirects to Supabase and then the provider. Chrome checks every redirect hop of a form submission. Keep in sync with `src/lib/auth-providers.ts` (a test fails if that provider list changes). |
| object-src, frame-ancestors | `'none'` | — |
| base-uri | `'self'` | — |

**Ad creatives:** while the policy is on, saving a campaign whose logo, image or video URL isn't from storage or an approved host is refused with an explanation, because members' browsers would block it. Uploading always works. There is no check while the policy is off.

### Violation reports (`/api/csp-report`, public by necessity)
- Ignored while off. POST only; content-type checked. Over 16 KB is refused, by `Content-Length` and while streaming (413).
- Rate limits per server instance: 10 reports per client per minute and 300 overall. Excess is dropped, and the dropped count is logged at most once a minute. Clients are identified by a hash of the IP, which is never logged.
- Each distinct violation is logged once per 10 minutes, as a single JSON line: directive, blocked origin, redacted page path and disposition.
- Redaction: query strings and fragments are dropped. Path identifiers (UUIDs, tokens, emails, long numbers, profile and invite slugs) become `:id`, `:token`, `:email`, `:n` and `:slug`; anything unusual becomes `:x`. Control characters are removed, so there's no log injection. Samples and raw bodies are never kept. Nothing is stored.

### Advertising media
`MAVS_CSP_MEDIA_HOSTS` stays empty (owner decision, 2026-12-15). Recommended practice: advertisers supply files, and MyAVSpace hosts them in its own storage (the upload control in the ad editor). That keeps every creative under the site's own origin, its retention and its takedown controls, with no third-party tracking pixels.

### Known limitations
- **Rate limiting is per server instance.** Vercel runs several instances and starts more under load. Each one keeps its own counters in memory, which reset when it recycles, so the effective limit grows with the number of instances. A determined sender can therefore exceed 10 per minute overall. This bounds log volume per instance; it is not an abuse boundary. The endpoint stores nothing and only writes bounded, redacted, deduplicated log lines, so the worst case is log noise. If that happens, the stronger control is a platform rate-limit rule (Vercel Firewall) on `/api/csp-report`, a configuration change that needs owner approval and may have cost. Turning the policy back to `off` also stops all report logging.
- **Reports are browser-supplied and unauthenticated.** Anyone can send fake reports, so they are diagnostic signals, never evidence. Decisions to loosen the policy need a reproduction in a real browser.
- **`style-src 'unsafe-inline'`** remains until inline styles move to CSS classes (see the policy table).

### Rollout
1. Preview with `report-only`: run `tests/browser/csp-check.mjs` with `EXPECT=report-only`, signed out and signed in (planner, production, labor, freelancer, admin sign-in page, an upload page, a page with fonts, a study guide with a video).
2. Preview with `enforce`: the same script with `EXPECT=enforce`. Also exercise the real flows: email sign-in, OAuth start, sign-up, an upload, and a study-guide video. Every page must pass: no violations, every script nonced, fonts loaded.
3. Production with `report-only` for about a week. Review the `{"csp":"violation"}` runtime log lines and fix or document each.
4. Production with `enforce`. Offline show-day access (#57) is not activated before this step.

### Rollback
- Set `MAVS_CSP=off` (or back to `report-only`) and redeploy. Alternatively, use Vercel's instant rollback to the previous deployment.
- No data changes are involved. The report endpoint goes inert when off.
- In `enforce` mode, if a page breaks: go back to `report-only` first (nothing is blocked), then fix.

### Performance
- Per request: one `randomUUID` plus base64, and a policy header of about 700 bytes on HTML responses.
- No rendering-mode change: every route is already dynamic (the root layout reads the theme cookie), so the nonce doesn't disable any static caching.
- Static assets (`/_next/static`) are outside the proxy matcher and unaffected.
- Report traffic is bounded by the per-instance limits above. Browsers send reports asynchronously, off the page's critical path.
