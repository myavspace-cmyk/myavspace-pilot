# Common safeguards for proposals 1 to 4 (revision 2)

These follow ChatGPT's mandatory safeguards (Issue #12, comment 7654684171). They apply to every proposal.

**Product approval:** founder, recorded in that comment. **Technical approval:** pending; this revision is submitted for review.

## 1. Approval gates (nothing happens without the matching approval)
| Step | Needs |
|---|---|
| Write code and migrations on a `claude/` branch (draft PR) | Technical review of this revision |
| Dry-run the migrations in an **isolated, throwaway** database (CI only) | Technical review of this revision |
| Apply any migration to the pilot database | **Separate, exact migration approval**: file name and SHA-256 |
| Change any storage or RLS policy in the pilot | Same exact approval; it ships in the migration |
| Turn a feature flag from `off` to `beta` or `on` | Founder, in MAVS Admin → Feature Management |

## 2. Feature flags: everything ships disabled
- Each migration inserts its flag into the existing `feature_flags` with **`status = 'off'`**:
  - `ros`: room run of show;
  - `floor_plans`;
  - `workspaces`;
  - `brand_overrides`.
- Branding Phase A (tokens) needs no database and no flag; it is a code-only visual change reviewed like any UI PR.
- **Server-side enforcement, not only hidden UI:**
  - every new RPC starts with `if not public.feature_enabled('<key>', auth.uid()) then raise exception 'Feature is off'`;
  - every new RLS write policy includes `public.feature_enabled('<key>', auth.uid())`;
  - read policies also require it, so data created during a beta stays invisible once the flag is turned off;
  - the app's routes are listed in `feature_flags.routes`, so the existing Feature Management gate shows the "off" message.
- `emergency_off` (already in the table) is the kill switch.

## 3. Database function standards (all new `security definer` functions)
- `set search_path = ''`. Every object is schema-qualified (`public.`, `storage.`, `auth.`).
- `revoke execute on function … from public, anon;` then `grant execute … to authenticated` **only** for user-callable RPCs. Internal helpers (notification fan-out, cleanup) are granted to no client role.
- **The first statements check the caller:** `auth.uid() is not null`, the feature flag, then the role check for the specific event, room or org. Ids from the client are never trusted.
- **Inputs are validated:** lengths, enums, hex colors, time ranges and array sizes. Errors are plain messages with no row data.
- **Writes are transactional:** row change, `activity` audit row and notification fan-out in one transaction, so a failure leaves nothing half-done.

## 4. Isolated migration dry-run (no pilot database, no new cost)
- A new CI job, `db-dryrun`, runs only on `claude/` branches that touch `supabase/`. It uses the **Supabase CLI local stack** in GitHub Actions (Docker; free for this public repository): `supabase start`, which provides Postgres 17 with `auth` and `storage` like the pilot.
- **Steps:**
  1. apply every existing migration from `supabase/migrations`;
  2. load fictional seed;
  3. apply the new migration;
  4. run its RLS, storage and negative tests (`supabase/tests/<feature>_check.sql`);
  5. run `supabase/rollback/<migration>_rollback.sql`;
  6. re-run the pre-existing checks to prove the rollback is clean;
  7. re-apply, to prove idempotency where declared.
- **No credentials:** the local stack generates throwaway keys. The job never receives pilot secrets and never connects to the pilot.
- **Output:** the job log plus a schema diff (`pg_dump --schema-only` before and after) uploaded as an artifact.

## 5. Testing strategy (every proposal)
- **SQL tests:**
  - each role is impersonated with `set local role authenticated; set local request.jwt.claims = '{"sub":"…"}'`;
  - each test asserts allowed reads and writes **and** denied ones (negative tests);
  - each test asserts a cross-company id or a forged parent is rejected;
  - each test asserts the flag-off state blocks reads and writes.
- **Storage tests** (proposal 2): signed URLs only for authorized users; uploads to foreign paths rejected; wrong type or size rejected; deleting another person's object rejected.
- **App tests:** pure unit tests for logic (time, DST, contrast, workspace resolution), and real React render tests with fixtures for each role and each error state, like the existing suite.
- **QA:** the rendered-HTML layout and accessibility checks (phone, tablet, desktop; light and dark).

## 6. Rollback (every proposal)
1. **Immediate:** set the flag to `off` (or `emergency_off`). This needs no deploy; reads and writes stop at the database level.
2. **Code:** revert the merge commit.
3. **Schema:** `supabase/rollback/<migration>_rollback.sql`, tested in the dry-run. It drops new functions, policies and tables, and removes new columns. **Data in the new tables is lost by design.** Before running it, export it with `supabase/scripts/export_<feature>.sql` (a read-only COPY to CSV run by an admin).

## 7. Resource and cost estimate (pilot scale: 7 events, 19 staffing requests, 11 stored files today)
| Item | Estimate | Cost |
|---|---|---|
| Database rows | under 10,000 across all four features in the pilot year | within the current plan |
| Storage (floor plans) | 1 to 10 MB per plan, about 3 versions per room, about 50 rooms per year: about 1.5 GB at most | within the current plan's storage; alert at 50% |
| Egress (signed plan downloads) | crew opening plans on site: under 5 GB a month | within the plan |
| pg_cron | one cleanup job every 15 minutes, reusing the existing scheduler | none |
| Edge Function (storage cleanup) | under 100 invocations a day, reusing the platform already used by `send-email` | within the free allowance |
| CI dry-run | about 6 to 8 minutes per run, on public-repository Actions | none |
| Engineering | about 13 to 18 days across all four, plus reviews | subscription |

**No new paid services.** If usage crosses 50% of any plan limit, work stops and the founder is told.
