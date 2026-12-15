# Engineering verification checklist (consolidated)

One list for reviewers. **✅** = done, with evidence. **⬜** = still open, with who unblocks it. Nothing on this list was applied to the pilot or production.

## A. Application (all PRs)
- ✅ Unit tests and CI green on every PR head (see the latest #12 report for heads and counts).
- ✅ New features ship behind default-off switches (`docs/plans/feature-switches.md`).
- ✅ Security fixes are not behind switches and fail closed (#62).
- ⬜ Browser QA of the switched-off features, after #49 runs (owner: #49 activation).
- ⬜ CSP report-only preview test, then removal of the temporary Vercel env var `2mV7RZZCupcTmvox` (owner: browser access).

## B. Financial privacy (migration 0, PR #62): first in line
- ✅ App gates: money page 404 (direct URLs); no quote, totals or change prices on the show page; billing filtered dual-role-safe; quote requests restricted; 6 server actions refused. Unit tests.
- ✅ Executable SQL: real function definitions, policies, grants and revokes; a separate grants table; per-recipient notification filter.
- ✅ Full-schema verification, before and after, 10 accounts:
  - reads, writes and direct API calls;
  - self-grant through every path;
  - grant and revoke, with a log only admins see;
  - authorized techs read but never write;
  - dual-role and cross-company accounts;
  - notifications, emails, activity log and dashboard tasks.
- ✅ Disclosure audit: activity log leak to labor companies and crew found and fixed; historical exposure on the pilot is 0 (0 in-house techs).
- ✅ Integration with #61 shown in draft #63 (do not merge): privacy check first, #61's panels need write access.
- ⬜ Independent code and SQL review (ChatGPT / reviewer).
- ⬜ Owner approval to release: app first, then the database in one transaction (release plan in `financial-privacy-fix.md`).

## C. Migrations 1–6 (`docs/plans/migration-drafts/`)
- ✅ Executable SQL for every stage, generated from current function bodies, with built-in preflights.
- ✅ Applied in order, each as one transaction, on the **complete application schema** (68 repo migrations, fingerprint-matched to the pilot), and tested through the real functions as each role. Results are in the README.
- ✅ Kept distinct from the stub-table tests, which prove logic only.
- ✅ Compatibility: new parameters have defaults, so today's app calls work. The one breaking call, `create_brief` (time zone required), is documented and ships with the app.
- ✅ Isolated E2E suites written for every stage (#49), flag-gated until the migrations are in the test stack.
- ⬜ Cedar Point Gala venue confirmation before stage 1 (owner or planner).
- ⬜ `btree_gist` installation approval before stage 2 (owner). `pg_cron` is already installed; the cleanup job stays uncreated until approved.
- ⬜ Independent DB security and concurrency review per stage (reviewer).
- ⬜ Profile-privacy E2E cases to add before stage 6 release (engineering).
- ⬜ Cancellation fee values: legal review (owner). Nothing is seeded or charged.

## D. Isolated pipeline (#49)
- ✅ Suites: base, cross-company matrix, financial privacy, booking, finance, gear, rooms and run of show, confidential events, offline browser.
- ✅ Event inserts work before and after stage 1 (`withTz`).
- ✅ Full-schema harness (`tests/fullschema/`) for database logic without images.
- ⬜ 7 image digests resolved and independently checked (any machine with Docker; the founder commits).
- ⬜ Owner approval to activate `.github/workflows/e2e.yml` (free on public-repo runners; no secrets).
- ⬜ First run, then the staged suites as migrations land.

## E. Known drift
- `admin_overview()`: the repo declares an unused variable that the pilot's version doesn't. Cosmetic; track with #51/#55.
- Local Postgres 16 vs pilot 17: `MAINTAIN` privilege only. Run the final check on 17 in the #49 stack.
