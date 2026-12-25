# Common safeguards for proposals 1 to 4 (revision 3)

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

## Revision 3 (answers to comments 7655140857 and 7656899093)
**Where earlier sections differ, this section wins:**
- section 2 is replaced by 2a: use `feature_on`, never `feature_enabled` directly;
- section 6 is replaced by 6a: rollback is non-destructive by default;
- section 4 is extended by 4a: the dry-run workflow is its own PR;
- section 7 is extended by 7a: plan limits checked, spend cap still to be confirmed.

### 2a. Feature flag semantics (verified in the pilot database, read-only)
- **Signature:** `public.feature_enabled(p_key text, p_user uuid) returns boolean`.
- **Verified behavior, in evaluation order:**
  1. **A key with no row returns `true`.**
  2. `emergency_off` returns `false`.
  3. A user in `block_users` gets `false`.
  4. **A user in `allow_users` gets `true` even when `status = 'off'`.**
  5. `status = 'off'` returns `false`.
  6. The `starts_at` and `ends_at` window applies.
  7. `beta` means internal accounts only; then categories, plans, markets and `rollout_pct`.
- **Consequences for these features:**
  - every new RLS policy and RPC uses a **fail-closed wrapper**, `public.feature_on(k)`. It's a `security definer`, `stable`, `search_path = ''` SQL function:
    ```sql
    select coalesce((select f.status <> 'off' and not f.emergency_off from public.feature_flags f where f.key = k), false)
           and public.feature_enabled(k, auth.uid())
    ```
    - a missing row is **off** (`coalesce(…, false)`);
    - `status = 'off'` or `emergency_off` is **off even for users in `allow_users`**. `feature_enabled` alone would let `allow_users` through; the wrapper doesn't;
    - with `beta` or `on`, the existing rules apply, including `allow_users`;
    - **execution context:** inside RLS policies and RPCs, `auth.uid()` is the caller's id, taken from the request's JWT claims. That holds because PostgREST sets `request.jwt.claims` for every request, including inside `security definer` functions. The dry-run tests check it by impersonating with `set local request.jwt.claims` and asserting that the wrapper sees the right user. `service_role` calls (the Edge Function) pass no user and get `false`, unless a function explicitly runs as a trusted job with no user (documented per function).
  - each migration inserts its flag row **first, in the same transaction**, with `status = 'off'`, `allow_users = '{}'` and `rollout_pct = 100`;
  - a pre-flight check in the dry-run asserts `allow_users` is empty for the four keys;
  - any later `allow_users` entry is a founder action, logged by the existing admin audit.

### 2b. Dependencies and order
| Feature | Depends on | Apply order | Disable order | Schema removal order (only if separately approved) |
|---|---|---|---|---|
| Branding Phase A (code only) | none | 1 | revert the code | n/a |
| Run of show (`ros`) | none | 2 | flag off | after plans |
| Floor plans (`floor_plans`) | `event_rooms` from run of show | 3 | flag off first | **first** (before run of show) |
| Workspaces (`workspaces`) | none | 4 | flag off | after branding B |
| Branding Phase B (`brand_overrides`) | workspaces, for company accent resolution | 5 | flag off first | first among these two |

### 6a. Rollback is non-destructive by default
1. **Default:** flag `off` (or `emergency_off`), plus a revert of the app code. All data stays in place.
2. **The `…_rollback.sql` files are written and dry-run tested but are never run by default.**
   - Removing schema (dropping tables or columns) is a **separate, explicitly approved, destructive action**.
   - Before it runs, the data is exported with `scripts/export_<feature>.sql` and the export is kept by the founder.
   - Removal runs in the reverse order in table 2b.
3. Each feature also ships a non-destructive `…_disable.sql`. It revokes `execute` on the feature's RPCs from `authenticated` and sets the flag to `off`. That is reversible by re-granting.

### 4a. The dry-run CI workflow is its own reviewed change
- **Separate PR:** the `db-dryrun` workflow is a `.github/workflows` change, so it goes in **its own draft PR**, separately reviewed under the existing workflow-policy tests, before any proposal uses it.
- **Pinned dependencies:**
  - actions pinned by commit SHA;
  - the Supabase CLI pinned to an exact version, with its checksum verified;
  - Docker images pinned by digest.
- **No secrets:** the job has `permissions: contents: read`, no `secrets.*` references, and no environment. The local stack's throwaway keys never leave the runner.
- **Triggers:** pull requests only, with no `pull_request_target`.

### 7a. Plan limits and budget (checked, not assumed)
- **Supabase:** the organization `mavs ventures` is on the **Pro** plan (read-only organization lookup). Supabase publishes these Pro quotas:
  - 100 GB file storage;
  - 250 GB egress;
  - 2 million Edge Function invocations a month;
  - 8 GB disk per project.

  The Pro spend cap is on by default. **I can't see whether this organization's spend cap is on**; the founder should confirm it in the Supabase billing settings before floor plans are enabled.
- **Current pilot usage (read-only):** a 27.6 MB database and 69 KB of stored files in 7 buckets. The estimates in section 7 stay under about 2% of storage and egress and well under 1% of function invocations.
- **GitHub Actions:** standard runners on this public repository; no paid runners are proposed.
- **Budget rule:** no step may create a charge. If any estimate is wrong and usage passes 50% of a quota, work stops and the founder decides.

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
