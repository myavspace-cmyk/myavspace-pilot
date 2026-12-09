# MyAVSpace pilot: handoff to Perplexity (takes over Dec 10, 2026)

Updated by Claude on Wed Dec 9, 2026 (ET) for Geovani Lopez (owner, MAVS Ventures). The first version was written Dec 5. A lot was built Dec 6–8; this note covers it. If anything here disagrees with `git log` on main, trust the history. `HANDOFF.md` at the repo root is the detailed running log (newest entries first) and has a section per phase.

**Owner's name is Geovani Lopez.** Earlier notes and comments say "Kevin"; that was a mistake. Same person, same decisions.

## Start here
1. `git pull` on main first. Several sessions have pushed to this repo (Claude, Perplexity from myavspace-cmyk, and a Claude session that built Phase 11 email on Dec 8).
2. Read `HANDOFF.md` (repo root), then `docs/security-review-2026-12.md`, `docs/roles-and-access.md`, `docs/email-setup.md`.
3. Check the latest Vercel production deployment of myavspace-pilot is green. As of Dec 9 it was READY (landing page merge 8fe0e71, then this note and the 4px corner change).

## Where everything lives
- Live pilot: https://myavspace-pilot.vercel.app (public landing page for visitors; members land on their dashboard)
- MAVS Admin: https://myavspace-pilot.vercel.app/mavs-admin/login (separate admin sign-in with MFA)
- Code: GitHub myavspace-cmyk/myavspace-pilot (Next.js 16 App Router, Turbopack, Supabase)
- Hosting: Vercel team "My AV Space" (slug my-av-space), project myavspace-pilot. Demo project mavs-demo is password-locked, reference only.
- Database and sign-in: Supabase project vfegzpurhlsdansctrpl
- Deploy: feature branch → Vercel preview READY → merge --no-ff to main → production builds automatically. Type errors only show on the Vercel build (node_modules are not installed in Claude's workspace).

## Standing rules (keep these)
- Build only in the pilot. The demo is reference only.
- Tests use fictional example.com accounts and fictional companies. Never route tests to MAVS Ventures, never touch real users, never assume roster counts.
- The shared test password is in myavspace-pilot/test-accounts.txt on Geovani's computer. Never put it in the repo, notes or a PR.
- Supabase: no DELETE or DROP on live data (confirm prompts may not reach Geovani). Soft deletes (removed_at); rollback scripts rename tables to *_archive. Run SQL in small execute_sql chunks.
- Every security-definer function uses `set search_path = ''`; new tables have RLS on and no grants; access goes through RPCs. Test with rolled-back SQL (`raise exception 'TESTRESULT %'` at the end).
- Admin actions are audited (trigger audit_admin_change → admin_audit). Sensitive admin actions need a fresh sign-in (MFA/password within 10 minutes).
- Billing stays OFF until Stripe is connected, tested and Geovani approves. Nothing is ever marked paid without a provider record.
- Ads are shown only to members on free plans, never to staff.
- Corner radius: **4px everywhere** (Geovani, Dec 9). Members' app: --r-btn in src/app/globals.css; landing page: src/app/landing/landing.css.
- Notifications page: Action Required goes at the bottom.

## Built since Dec 5
Details for each are in HANDOFF.md.
- **Dec 6:** Phase 4 (show day, wrap check-in, labor billing, recap); Phase 5 sign-up and approval, then open sign-up (companies and freelancers join at once, coworkers wait for their company admin); security review; mobile polish.
- **Dec 7:** Skills quiz drafts and study guides (A1, A2, V1, V2, L1, L2, GAV); verified / not-yet-evaluated badges.
- **Dec 7:** Sign-ups admin dashboard (/admin/signups).
- **Dec 7 — MAVS Admin security:** invite-only admins, authenticator-app MFA, 5 roles + 9 permissions, sessions with 15-minute idle lock and 8-hour limit, login history, lockout, alerts, immutable audit log, Security Center (/admin/security). See SECURITY.md.
- **Dec 7–8 — Platform Management Center (phases 2–10)**, all under /admin:
  - Accounts and approval rules per account type; company verification; bulk actions as saved batches (preview, typed count, second admin above 25 accounts or for all members, run-once, every-15-minutes job `mavs-admin-due-jobs`).
  - Plans in the database (plans table), membership tools and history, promo codes, fee rules, billing sync queue (billing_outbox, held).
  - Advertising: advertisers, agreements, invoices (recorded only), campaigns, 11 placements, targeting, reports.
  - Feature Management (flags enforced in the proxy, menu and database; maintenance mode; emergency off) and Content Management (announcements, banners, welcome, help/FAQ, public pages /p/<slug>, legal pages with second-admin review).
  - Communications (messages with audiences, test sends, typed-count confirm, second admin above 25 or for everyone, scheduling, delivery report, consent and unsubscribe).
  - Reports & Analytics (charts + CSV) and a Revenue overview (collected = $0 until a provider).
  - Support & Moderation (member requests, reports, disputes, appeals; admin queue) and Marketplace moderation (hide/restore listings, enforced in RLS and listing functions).
  - Platform Settings (contact, markets, registration open/paused per account type, time zone, defaults) and Integrations status (read-only).
- **Dec 8 — Phase 11 email notifications** (another Claude session): email_outbox, send-email Edge Function (Resend), pg_cron mavs-email-worker and mavs-reminders, branded Supabase Auth templates. Built and deployed; see docs/email-setup.md for what must be set up before anything sends.
- **Dec 8–9 — Public landing page** at "/" for signed-out visitors: live-events marketplace design (#8208C9, Playfair Display headlines, 4px buttons), fixed full-page background photo (public/brand/hero-live-events.webp) under a 75% black overlay, JOIN MAVS + LOGIN in the top bar, example phone screens, 8 industry categories, network diagram, join section, photo strip, footer. Everything is editable at /admin/content/landing (draft, preview, publish, versions). Photos upload to the public `site-images` bucket.

## Admin accounts (Dec 9)
- Geovani's Super Admin account (myavspace@gmail.com) is active. It does **not** have an authenticator app yet, and "require MFA for admins" is off.
- The Jamie test admin (admin.jamie@example.com) has been **removed**. Older notes and tests that use it no longer work.
- Pending invite: sales@mavsventures.net as Account Admin with all 9 permissions (not Super Admin). Expires Dec 15.
- The original email-less Super Admin setup link was **revoked** on Dec 9 at Geovani's request.

## Open items (most need Geovani)
| # | Item | Status / next step |
|---|---|---|
| 1 | Corner radius | DONE Dec 9: 4px everywhere. |
| 2 | Admin MFA | Geovani to add an authenticator app, then turn on "require MFA for admins" in the Security Center. |
| 3 | Old Super Admin setup link | DONE Dec 9: revoked. |
| 4 | Stripe | Not set up. Needed before any charging (memberships, fees, ad invoices). Steps on /admin/integrations. |
| 5 | Resend | Email code is ready (Phase 11, docs/email-setup.md). Needs the account, domain DNS, secrets and Supabase SMTP. Until then, sign-in emails use Supabase's rate-limited sender. |
| 6 | Twilio | Optional, for texts; not started. |
| 7 | Legal pages | Terms, Privacy and Community Guidelines are not published. They need text plus a second admin's approval in Content Management. |
| 8 | Platform Settings | Time zone is Central (America/Chicago); Geovani is in New York. Support email, phone and mailing address are blank. |
| 9 | Landing page | Category and photo-strip photos still to upload. Transportation, Staging & Rigging, Business Services, Venues and Repair show "Coming soon" until those marketplaces exist. About and Advertise footer links appear once /p/about and /p/advertise are published. |
| 10 | Search engines | The whole site is noindex while it's a pilot (src/app/layout.tsx). Remove at launch. |
| 11 | Leaked-password protection | Turn on in Supabase Auth settings. |
| 12 | Demo and directory page | Take mavs-demo down? Read-only Position Directory for everyone? No answer yet. |

Still demo-only (not in the pilot): Run of Show, rooms and media uploads, the Production Requirements questionnaire, Approved Production Companies, saved crews, staff and PM roles, freelancer radius. The check-in-lead freelancer still can't upload the signed sheet.

## Testing
- Rolled-back SQL checks per phase (see each migration's notes in HANDOFF.md); supabase/tests/*.sql for earlier phases.
- E2E tests: tests/*.mjs with runner tests/run.mjs (Vercel Sandbox + Playwright; env BASE_URL, PILOT_PW, SUPABASE_URL, SUPABASE_KEY, ADMIN_EMAIL). `npm run test:safe` runs the read-only checks. Tests that sign in as admin.jamie need a new fictional admin first.
- QA shows are "QA Check Show N"; start new ones at 18. tests/seed-demo.mjs is not idempotent: don't re-run it on the live pilot.

## Technical gotchas
- src/proxy.ts is the middleware: sign-in gate ("/" and /brand/* are public for the landing page), account-state check, feature gate and maintenance, admin_gate for /admin.
- page.tsx may only export the page (and metadata); shared helpers go in src/lib. Constants shared by client and server components belong in src/lib, never in a "use client" file.
- Changing a live function: save its definition to a rollback_* table first, then rewrite from pg_get_functiondef() with string replace (open_gigs, list_classes, av_directory, submit_signup and run_due_admin_jobs were patched this way).
- apply_migration can time out waiting for Supabase approval (pg_cron, storage). Tell Geovani, then retry after his OK.
- Keep Supabase "Allow new users to sign up" ON; sign-up rules are enforced by submit_signup and the database.
- RLS policies that reference each other recurse: use the security-definer helpers.
- Geovani Lopez and real invited crew are real people on the MAVS roster. Don't touch them in tests.
