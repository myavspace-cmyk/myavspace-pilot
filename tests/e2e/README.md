# End-to-end tests (draft, not active)

Full workflow and permission tests on a **temporary private database**. Each run builds one from the repo's migrations, seeds a fictional world, runs the tests, and deletes it.
It never touches the pilot or production, and needs **no stored credentials**. The design is in `docs/plans/e2e-testing-proposal.md`; the workflow is `.github/workflow-drafts/e2e.yml` (inactive until owner approval).

| File | What it does |
|---|---|
| `run.mjs` | Orchestrator. Refuses non-loopback targets. Seeds once, then runs every `*.e2e.mjs`. The run password goes only through the environment and is masked. Fails on any skip or zero passes. |
| `seed.mjs` | Creates one account per role the way the product does (pilot invite, then sign-up; the auth trigger adds the profile, membership and roster link), plus five companies and three shows. |
| `lib.mjs` | Loopback checks, clients, the per-run password, log redaction. |
| `access.e2e.mjs` | Cross-company and cross-role restrictions through the API: shows, gear, quotes, admin, direct table writes. |
| `lifecycle.e2e.mjs` | Planner → production → labor → technician: quote, approval, position, routing, offer, acceptance, call change and acknowledgement, hours, review, invoice. Crew pay is never visible to planners or rivals. |
| `change-approvals.e2e.mjs` | Change-order answers through `respond_change`: duplicate submission, stale and revised amounts, unauthorized users, and two devices answering at once (exactly one wins). Backs #54. |
| `warehouse.e2e.mjs` | Inventory, kit, gear list, shortage, rental from another company, delivered, returned. Rivals can't see any of it. |
| `browser.e2e.mjs` | Every role signs in through the real login form at desktop, tablet and phone, in light and dark. Checks: home has no errors and no sideways scroll; refused pages are refused; another company's show is never shown. |
| `schema-parity.sql` / `.mjs` | Fails if the repo's migrations don't rebuild production's schema exactly: functions (comment-insensitive), columns, RLS policies, RLS on/off, indexes, constraints, triggers, table grants and function grants against `fixtures/prod-schema-fingerprint.json` (captured read-only from the pilot). |
| `db-url.mjs` | Loopback-only Postgres URL for the parity check. |

**Roles:**
- planner;
- production admin, production office, Labor department, Warehouse department, in-house technician;
- a rival production company;
- labor provider admin;
- a rental vendor company;
- two freelancers;
- a dual-role (company and freelancer) account.

A MAVS platform admin needs a separate admin invite flow and is a planned addition.

**Not run locally or in CI yet:** these tests need the local Supabase stack (Docker) and the workflow. Every database call was checked statically against the production schema (names, parameters, columns, defaults). The first approved run will show the remaining issues.

**Container pins (before the first isolated run):** `.github/workflow-drafts/supabase-images.lock` still lists 7 PENDING digests. They must be resolved from a machine that can reach `public.ecr.aws` (`docker buildx imagetools inspect public.ecr.aws/supabase/<name>:<tag>` prints the digest) and reviewed. `image-lock.mjs` refuses to start the stack while any digest is PENDING. Migration history is out of scope here: see #51.
