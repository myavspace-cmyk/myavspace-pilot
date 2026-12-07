# MyAVSpace pilot: handoff to Perplexity (takes over Dec 10, 2026)

Written by Claude on Sat Dec 5, 2026 (ET) for Geovani Lopez, founder of MAVS Ventures / MyAVSpace (myavspace@gmail.com). Earlier notes and migration comments called him "Kevin"; that was a mistake. His name is Geovani Lopez. This note covers where things stood on Dec 5. If anyone worked on the repo between Dec 6 and Dec 9, run `git log` on main since Dec 5 and trust that history over this note.

## Start here
1. `git pull` on main first. Claude and Perplexity have both pushed to this repo (Perplexity's PRs come from myavspace-cmyk).
2. Geovani's full handoff bundle (START-HERE.md, notes/pilot-technical-notes.md, the demo and design screenshots) lives on his computer in Desktop\MAVS-project. The parts you need are summarized below; ask Geovani for anything else.
3. Check that the latest Vercel production deployment of myavspace-pilot is green. As of the night of Dec 5, it was: the last 6 production deploys were all READY, the newest being commit 33a206d ("Password-lock the click-through demo"). The earlier "Production deployment failed" emails were for older builds and are resolved.

## Where everything lives
- Live pilot: https://myavspace-pilot.vercel.app
- Code: GitHub myavspace-cmyk/myavspace-pilot (Next.js 16 App Router + Supabase)
- Hosting: Vercel team "My AV Space". Pilot project prj_JCGgIccTPKZykOmuFZav3myIvoQq. Demo project mavs-demo prj_A8bnKMJ99lvwNZwOmK6x8HSnuhVe (password-locked, reference only).
- Database and sign-in: Supabase project vfegzpurhlsdansctrpl
- Deploy: push to main, then create a Vercel production deployment from GitHub main.

## Geovani's standing rules (please keep these)
- Build only in the pilot. The demo (mavs-demo.vercel.app and av-app-demo/index.html) is reference only.
- Tests use fictional example.com accounts and fictional companies (Coastline Crew Co, Brightline, Northlight, Harbor & Pine, Summit Ridge). Never route tests to MAVS Ventures, never touch real users, and never assume roster counts.
- The test password is in Geovani's test-accounts.txt (in his MAVS-project folder, not in this repo). Never put it in the repo, in notes or in a PR.
- Supabase: no DELETE or DROP (the confirm prompt may not reach Geovani). Use soft deletes (removed_at) and run SQL in small execute_sql chunks.
- Corner radius is 6px (--r-btn in src/app/globals.css) until Geovani decides (see open items).
- Notifications page: Action Required goes at the bottom.
- Suggest a Change is app-wide, and only MyAVSpace admins review it. The admin test account is admin.jamie@example.com.

## What's built in the pilot
- MAVS Admin security (Dec 7), details in SECURITY.md. Admin sign-in at /mavs-admin/login (the member login never opens /admin). Roles: Super, Account, Billing, Content, Support, plus per-person permissions. Authenticator-app MFA (AAL2), required for all admins once the Super Admin switches it on in the Security Center (/admin/security). 15-minute idle lock, 8-hour limit, fresh sign-in within 10 minutes for sensitive actions, sign-in lockout, alerts, append-only audit log, last-Super-Admin guard and break-glass recovery. Admins come only from invites. The owner's one-time setup link (Super Admin, 14 days) was given to Geovani directly. Migration 20261207200000_admin_security; rollback in supabase/rollback/; tests in supabase/tests/admin_security_check.sql (62 checks, all passing).
- Sign-ups admin (Dec 7) at /admin/signups, MyAVSpace admins only (page check plus admin_require() in every RPC). Every account sorted into Freelancers, Production Companies, Labor Providers, Internal Staff (MyAVSpace admins plus accounts marked internal) and Event Planners. Per account: edit details, approve/pending/reject, block/unblock, suspend until a date/reactivate, and set membership plan, status, trial end, renewal and expiry from the existing plan catalog (company plans apply to the whole company). Approval, access and membership are stored separately in public.account_controls; a trigger keeps auth.users.banned_until in sync, so pending, rejected, blocked and suspended accounts cannot sign in, and src/proxy.ts sends any that are still signed in to /account-status. Auto-approve is on by default (pilot_settings auto_approve); turning it off makes new sign-ups wait as pending. Admins cannot act on their own account. Migration 20261207170000_account_admin, expected results in supabase/tests/account_admin_check.sql. Billing is still off: plans are records only.
- Phase 4 (Dec 6, show day and wrap): Show day /events/[id]/day; Wrap check-in /events/[id]/wrap (bulk return, damage needs a note, rentals due back); labor company bill rates per position on Billing and Bill for hours /events/[id]/bill (labor invoices LI-xxx to the production company, recorded paid there; planners never see them); Recap /events/[id]/recap and "Remember from last time" on upcoming shows (same venue or same client). Migrations 20261206120000/130000/140000, check supabase/tests/phase4_check.sql. Demo data: Coastline rate card has two positions, LI-301 on Fall Client Mixer is void and LI-302 ($462) is open, and a shared QA note on Fall Client Mixer.
- Rentals (Phase 3, Dec 6): /rentals page, Request a rental on gear lists and Warehouse > Shortages. Booked rentals count in gear_availability. A closed "QA test" rental on Riverside Tech Expo is leftover test data.
- Phases 1–10: look and feel, schedules, crew, call changes, check-in, change requests, quotes and invoices, notifications, gigs with Find freelancers, and Find AV Services.
- Menu sections ported from the demo: Home, Bulletin, Tasks, Classes, Jobs, History, Invoices, Suggest a Change, Plans & Billing.
- Master AV Position Directory: 14 departments and 257 positions, admin page at /admin/directory. 19 safety-sensitive positions need a verified certification before an offer can be sent, and 15 are flagged as possible duplicates.
- Perplexity's in-house labor teams and warehouse/gear lists.
- Claude's warehouse Shortages tab and gear prep tracking.
- Billing is off. Invoices can be sent and marked paid, but nothing is ever charged.
- Sign-up is open to everyone (Dec 6). People joining an existing company are confirmed by that company's admin; techs prove skills through the in-app quiz.

## Phase 5 (ready for real customers): decisions and status, Dec 6
Geovani's decisions:
- In-house team members: hours are tracked and approved only; pay stays in the company's own payroll.
- Rental companies do NOT see each other's availability; rentals stay request-and-quote.
- Money flows in the app (when billing is on): planner pays production, production pays outside labor, labor pays freelancers, renters pay rental companies.

Status:
- Security review DONE (docs/security-review-2026-12.md). One fix applied: migration 20261206160000_security_tighten_grants. Read its "Before real customers" list.
- Waiting on Geovani's accounts: email sender (Resend or similar, plus DNS on his domain), texting (Twilio or similar), payments (Stripe Connect or similar).
- Sign-up and approval DONE (Dec 6): public /signup (new company, join my company, freelance technician); MyAVSpace admins approve companies and freelancers at /admin/signups; company admins approve coworkers on Team & invites. Approval writes a pilot_invites row (new column `independent` for freelancers), so the invite gate and first-sign-in trigger do the rest. Migration 20261206170000_phase5_signup, check supabase/tests/phase5_signup_check.sql. Clicked through: signed-out sign-up (company, join, error case) and Taylor approving a coworker. Known limits: signed-out sign-up reveals whether an email already has an account; no CAPTCHA yet (honeypot field + 500-pending cap); approved people sign in by email link, so custom email (Resend) matters.
- New fictional test login: qa.rentals@example.com (Morgan Vale), admin of QA Rental Partners, a production company made through sign-up. Use it for the rental company side. Also a fictional approved coworker invite: qa.drew@example.com at Coastline (never signed in).
- OPEN SIGN-UP (Geovani, Dec 6 late): nobody approves sign-ups. New companies are created at once (signer = admin); freelancers get an account at once; someone joining an existing company gets an account at once but sees that company only after one of its admins confirms (Team & invites). The sign-up page emails the sign-in link right away. Sign-up never reveals whether an email is already on MyAVSpace. Migrations 20261206200000_signup_no_email_probe and 20261206230000_open_signup; check supabase/tests/open_signup_check.sql (phase5_signup_check.sql is superseded).
- SKILLS QUIZ DONE (Dec 7): /quiz for techs, one quiz per position (A1, A2, V1, V2, L1, L2, GAV; Geovani dropped stagehand as a concert role). 10 questions, pass at 8, retry 24 h after a fail; questions and answer order shuffle each time, answers are graded in the database and never sent to the browser. Passing adds a tech_verifications row. Companies see "Verified A1, ..." or "Not yet evaluated" next to names on Find freelancers, Crew/Staff Roster, gig applicants and job applicants; techs can do everything before passing. MyAVSpace admins read the bank with answers at /admin/quiz. Questions are DRAFTS waiting on Geovani's review: docs/skills-quiz-questions.md. Migration 20261207090000_tech_quiz, check supabase/tests/tech_quiz_check.sql.
- STUDY GUIDES DONE (Dec 7): each quiz position has a study guide at /quiz/<position>/study (content in src/lib/study-guides.ts, DRAFTS for Geovani: docs/study-guides.md). "Study" button on the quiz list, links from the quiz and from a failed result. Classes can be tagged "Prepares for quiz" (classes.position_id, migration 20261207100000_class_position); upcoming tagged classes show on the study guide. Recorded videos can be added to the guides later.
- PAID EVALUATIONS DONE (Dec 7): each quiz position has three buttons: Study / Take quiz / Get evaluated. Production companies offer hands-on evaluations per position with a fee (Evaluations page, admins only edit). Techs must pass that position's quiz first; one open request per position; can't be evaluated by their own company. Company schedules (ET), marks paid (tech pays directly until Stripe), records Passed / Not a pass. Pass = tech_evaluations row = purple "Evaluated A1" badge, shown above green "Verified". Migration 20261207110000_paid_evaluations, check supabase/tests/paid_evaluations_check.sql. Sample fictional offers from Brightline for A1, A2, V1, GAV. Later: card payment through Stripe Connect.
- GEAR LISTS + GEAR QUIZ DONE (Dec 7): under each Skills quiz position a "Gear" sub-menu: Gear list (/quiz/<pos>/gear: photo, brand/model, category, description, tips, manual link, "I can run this" tick that companies see as "Runs: ...") and Gear quiz (/quiz/<pos>/gear/quiz: up to 10 random questions from that position's gear, pass 80%, retry 24 h; server-tracked sessions so answers are never sent and can't be cherry-picked). Passing = blue "Gear A1" badge. MyAVSpace admins manage it all at /admin/gear (add/edit/hide gear, photos to the public gear-photos bucket, write/edit/turn off questions; a position's quiz opens at 5+ questions). Starter list: 26 pieces (audio shared by A1/A2, video by V1/V2, lighting by L1/L2, GAV own), one DRAFT question each. Migration 20261207130000_gear_quiz, check supabase/tests/gear_quiz_check.sql.
- QUIZ MANAGEMENT DONE (Dec 7): MyAVSpace admins run the Skills Quiz system at /admin/quizzes (menu: Quiz Management). Hub lists every position in the directory (260; new positions appear automatically) with status No quiz / Draft / Published / Unpublished / Archived. Per-position editor (/admin/quizzes/<pos>): question bank (multiple choice 2-6 answers or true/false, right answer, explanation, optional image, reorder, pause, remove), settings (questions per attempt default 10, pass % default 80, retry wait default 24 h, intro), study materials (sections + images/diagrams/PDFs/videos up to 50 MB uploaded straight from the browser to the public quiz-media bucket, or YouTube/Vimeo/web links), hands-on requirements (checklist; companies tick each item on /evaluations and a pass needs every required item), version history. Publish locks a snapshot in quiz_versions; techs draw N random questions from the live version via quiz_sessions and are graded against that snapshot (mid-quiz techs finish on their version). Preview (/admin/quizzes/<pos>/preview) grades the draft without recording. Results + per-tech verification history at /admin/quizzes/results. All writes are admin-only definer functions; quiz_versions/quiz_questions have no grants (answers never reach techs). Existing 7 quizzes became version 1; old attempts and badges untouched. Study guides moved from code into study_sections (src/lib/study-guides.ts removed). After submitting, techs see right/wrong per question with explanations (not the right option). Migration 20261207150000_quiz_management (+ seed in the same file), check supabase/tests/quiz_management_check.sql. Defaults chosen while Geovani's Decisions sheet was blank: video uploads up to 50 MB plus links; checklist gates a pass; gear quizzes stay on /admin/gear; admin login still the test account Jamie.
- Email matters now: Supabase's built-in sender is for testing only, so real people's sign-in links need a custom sender (Resend or similar) before launch.
- supabase/scripts/switch_to_real_data.sql: written, NOT run. Needs Geovani's go and a real MyAVSpace admin email.
- Mobile polish for technicians DONE (Dec 6), checked at 375px wide as Jordan: header no longer repeats the page title over the logo; home stat tiles sit in one row; check-in rows on phones show name, position and call together with full-width Check in / Check out buttons; past shifts that still need worked hours now stay on the agenda with an "Hours needed" chip (the home to-do link used to land on an empty list); profile "find me" checkbox sits beside its text; positions header wraps; Show day phone numbers stay on one line. Gigs and the Technician Menu were already fine.
- Not started: switch to real data (last).

## Phase 4 follow-ups
- Show day, wrap, recap and billing were clicked through as Riley; rate card, Bill for hours, void and re-bill were clicked through as Taylor (Dec 6). The rental company side (opt in, quote, deliver, return) was clicked through as Morgan Vale (qa.rentals@example.com, QA Rental Partners) with Riley booking (Dec 6). A returned QA rental from QA Rental Partners now sits on Riverside Tech Expo.
- Ideas not built: wrap check-in on a phone layout pass, PDF export of labor invoices, a recap rollup across many shows.

## Open items on Dec 5 (most need a decision from Geovani)
| # | Item | Status | Next step |
|---|---|---|---|
| 1 | Phase 3 rental requests | DONE Dec 6 (Claude). Opt-in "We rent gear", request from shortages, quote total + note, book one, delivered/returned. Migration 20261206060000, check supabase/tests/phase3_rental_check.sql, page /rentals. | Vendor-side screens (quote, deliver, return) were checked by SQL only: no second production test account exists yet. |
| 2 | production.riley@example.com password | DONE Dec 6: reset to the shared test password with Geovani's OK. | Run tests/warehouse-prep-check.mjs if you want the warehouse-prep check. |
| 3 | Corner radius | Geovani's directory spec said 4px; the pilot uses 6px. | Waiting on Geovani's pick. |
| 4 | Geovani's own admin account | Waiting on which email to use. | Add it to pilot_invites with platform_admin once he says. |
| 5 | Email sending | Supabase's built-in sender is rate-limited and only reaches team members. | Set up custom SMTP (e.g. Resend) before inviting more testers. |
| 6 | Read-only Position Directory page for everyone | Offered to Geovani, no answer yet. | Ask Geovani. |
| 7 | Take the demo down? | Offered to Geovani, no answer yet. | Ask Geovani. |

Also still in the demo only (not in the pilot yet), per Geovani's Dec 1 test guide: Run of Show, rooms and media uploads, the Production Requirements questionnaire, subscription plans and fees, Approved Production Companies, saved crews, staff and PM roles, and the freelancer radius and ads. There's also a small gap: a freelancer who is check-in lead can't upload the signed sheet yet.

## Testing
- E2E tests are tests/*.mjs with runner tests/run.mjs. They run in a Vercel Sandbox with Playwright. Pass BASE_URL, PILOT_PW, SUPABASE_URL and SUPABASE_KEY (plus ADMIN_EMAIL where needed) as env.
- `npm run test:safe` runs the read-only checks (your runner).
- New QA shows are named "QA Check Show N". 17 is the latest in use, so start new ones at 18.
- tests/seed-demo.mjs is not idempotent, so don't re-run it on the live pilot.
- Seeded demo shows (all through Coastline Crew Co): Riverside Tech Expo, Maple Leaf Awards Night, Harborview Leadership Retreat, Fall Client Mixer, and the Spring Sales Kickoff brief.

## Technical gotchas
- src/proxy.ts is Next 16's middleware. Server actions redirect with ?msg= or ?err=.
- Security-definer RPCs use search_path=''. Constants shared by client and server components belong in src/lib, never in a "use client" file (that broke a build once).
- Keep Supabase "Allow new users to sign up" ON. The invite trigger does the gating, and turning the switch off breaks magic-link invites.
- labor_roster.notes is private through column grants, so read it via labor_crew(). Profiles are edited only through update_my_profile().
- action_items() was patched in place with a DO block. Edit the live definition, not the Phase 8 migration file.
- RLS policies that reference each other recurse and break org lookups. Use the security-definer helpers (brief_visible, brief_is_mine, planner_asked_me).
- Position Directory data flows from data/av-master-positions.tsv through scripts/gen-av-directory.py to data/av-master-positions.json, then admin_import_positions(jsonb). Keys are stable, so re-importing updates rows.
- Geovani Lopez (real person) is the MAVS Ventures admin, and real invited crew are on the MAVS roster. Don't touch them in tests.

## Docs that may not be reachable
The directory plan, directory report, Phase 3 rental plan and pilot test guide were Claude artifacts in the owner's old account. Geovani's pilot test guide also went out by email on Dec 1 (subject "Login"). Ask Geovani if you need the others.
