# Full-schema verification (local, throwaway)

This reproduces the application's **complete** database schema by applying **every repository migration in order** to a throwaway local Postgres. Database drafts are then checked against the real tables, policies and functions, not stub tables.
- It needs no Supabase images and no network, which is unlike the #49 CI pipeline.
- **It never touches the pilot or production.**

## Files
| File | Purpose |
|---|---|
| `supabase_compat.sql` | Minimal Supabase stand-in: `anon`, `authenticated` and `service_role`; the `auth`, `storage`, `cron`, `net` and `vault` schemas; `auth.uid()` from the JWT claims; **Supabase's default grants (all table privileges to `anon` and `authenticated`)**, so RLS is the only guard, as in production. `pg_cron`, `pg_net` and Vault are inert stand-ins. |
| `apply.sh <repo> <db>` | Applies `supabase/migrations/*.sql` in order, one transaction each, and stops at the first error. |
| `seed.sql`, `actions.sh` | Fictional companies and 10 accounts, created through the real invite-gated sign-up; financial activity through the real RPCs, as each user. |
| `as.sh <db> <user> <sql>` | Runs SQL as that signed-in user (`authenticated` + JWT claims): what a direct API call does. |
| `readmatrix.sh`, `writetests.sh` | Financial-privacy read matrix and write, self-grant, grant, notification and activity tests. |

## Run
```sh
createdb schema_only && psql -d schema_only -c 'alter database schema_only set search_path = "$user", public, extensions'
psql -d schema_only -f supabase_compat.sql
./apply.sh <repo checkout> schema_only            # expect: applied 68 migrations
createdb -T schema_only seeded && psql -d seeded -f seed.sql && ./actions.sh seeded
createdb -T seeded today && createdb -T seeded fixed
psql -d fixed --single-transaction -f <repo>/docs/plans/financial-privacy.migration-draft.sql   # from PR #62
./readmatrix.sh today; ./readmatrix.sh fixed; ./writetests.sh today; ./writetests.sh fixed
```

## Fidelity to the pilot
Compare `tests/e2e/schema-parity.sql` against `fixtures/prod-schema-fingerprint.json`.
- **Exact matches:** columns, policies, RLS flags, indexes, constraints, triggers and function grants.
- **Known differences:**
  - Table grants: the Postgres 17 `MAINTAIN` privilege, when running locally on 16.
  - `admin_overview()`: cosmetic repo drift (an unused variable), noted for #51/#55.

## What this does NOT replace
The #49 pipeline: a real Supabase stack (GoTrue sign-in, PostgREST, Storage), the app in a browser, and direct URLs. Use this for database logic and permissions; use #49 for the end-to-end paths.

## Migration chain (stages 0–6)
```sh
FIX0=<pr62>/docs/plans/financial-privacy.migration-draft.sql FIX0B=<pr62>/docs/plans/crew-compensation-privacy.migration-draft.sql \
  STAGES=<pr46>/docs/plans/migration-drafts ./mkchain.sh chain 6
# Crew pay / roster notes (migration 0b): chain 0 without FIX0B, load pay-seed.sql, copy the database, apply 0b to the copy,
# then ./paytests.sh <before> and ./paytests.sh <after> after
# Old/new app compatibility: python3 rpccompat.py <app>/src <db>   (every rpc() call must resolve to exactly one function)
./stage2tests.sh chain   # each stageN test expects a fresh chain built to stage N
```
`local-mapping.sql` holds the time zones for the three local test shows. The pilot mapping file is used only on the pilot.
