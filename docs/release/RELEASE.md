# Release 1: sequence, manifest, backup and rollback

Nothing here has been run on the pilot except the read-only preflight (all 8 checks ok, Dec 12, 2026). Every step needs
independent approval. Flags stay **off** throughout; turning features on is a separate, later decision.

## 1. Code (one PR at a time, independent approval each)
#23 → #25 → #26 → #29 → #31 → #32 → #33 → #34 → #35 → #36 → #38 → #39; #27 (landing) is independent.
#37 (integration workflow) is reviewed separately and stays inactive. #40 is an integration check only: **never merge it**.
The app fails closed while migrations are not applied (no `feature_on` → every new feature off), so code can ship first.

## 2. Migration manifest (SHA-256 at release-candidate head)
Apply in this order. Before each file, check its hash: `sha256sum <file>` must match exactly.

| # | File | SHA-256 |
|---|---|---|
| 1 | `supabase/migrations/20261213100000_workspaces_flag.sql` | `fa7e7e6aa8e407e854f293391b8846ddbb47d32ba8feef5710512043e9d6a88b` |
| 2 | `supabase/migrations/20261213110000_room_run_of_show.sql` | `b13b560077978d6bd59c59ba0017a76527c4ca49e99ed5205bbaf90bb858e749` |
| 3 | `supabase/migrations/20261213120000_room_floor_plans.sql` | `590095d66676a502bdc2c3c29ee6ba7a5adda35283fe3ef2ae6732f056d283a4` |
| 4 | `supabase/migrations/20261213130000_brand_overrides.sql` | `5f7d6d296c3d90cca888ff606ee3954dd2426c35fa23fc76e31bf72d038a6556` |
| 5 | `supabase/migrations/20261213140000_create_brief_planner.sql` | `4145c67fce29fee6c4980618c973623f7e34aeed176ecafef1ac9a4a34c65f26` |

Supporting files: `supabase/release/preflight.sql` `56f1e131…0da62`; disable scripts
`…workspaces_flag_disable.sql` `7d0463bd…85763`, `…room_run_of_show_disable.sql` `8d85d605…080fc`,
`…room_floor_plans_disable.sql` `e3014c23…2a5`, `…brand_overrides_disable.sql` `af7e2e90…e6660`;
`…create_brief_planner_rollback.sql` `1d846eac…10858`; activation (not approved) `floor_plans_cleanup_schedule.sql` `6dd2223f…bdee`.

## 3. Sequence for the database (authorized person, after approval)
1. **Preflight:** run `supabase/release/preflight.sql` (read-only). Stop unless every row is `ok = true`.
2. **Backup:** confirm in the Supabase dashboard (Database → Backups) that a scheduled backup completed today, then take a
   manual dump on a trusted machine: `supabase db dump --project-ref vfegzpurhlsdansctrpl -f pre_release_schema.sql` and
   `supabase db dump --project-ref vfegzpurhlsdansctrpl --data-only -f pre_release_data.sql`. These contain personal data:
   store them securely, never in the repository or chat.
3. **Apply** migrations 1–5 in order, verifying each hash first. Migration 4 refuses to apply if a table-level write
   grant exists on `orgs`/`profiles` (by design). Apply 5 before ever turning on `workspaces`.
4. **Post-check:** the four flags exist and are `off`; `select key, status from public.feature_flags where key in
   ('workspaces','ros','floor_plans','brand_overrides')`. Run the Supabase security advisor; expect no new warnings.
5. **Stop.** Activation is a separate approval. **Test accounts only** (verified against the pilot's real
   `feature_enabled`, `supabase/tests/local/flag_semantics_test.sh`, 9/9): `status = 'on'`, `rollout_pct = 0`,
   `allow_users = {test account ids}`. Not `status = 'off'` + `allow_users` (stays off: `feature_on` refuses `off`), and
   not `beta` (also turns it on for every internal account). `emergency_off` turns it off for everyone. Activation and the floor-plans secret, Edge Function
   deploys and cleanup schedule (`docs/design/floor-plans-activation.md`) are separate approvals.

## 4. Known limitations (accepted for release, documented)
- **Show notes (history and recap):** a save is refused if the note changed since the form loaded (fingerprint
  re-checked on the server). The check and the write are two steps, not one transaction: two saves of the same note
  within the same instant can still let the later one win. Closing this fully needs a version check inside
  `save_show_note` (a database change, not in this release).
- **Landing page admin:** save, publish, restore, load suggested copy and undo are refused if another admin saved the
  draft since the page loaded (draft last-saved time). Same residual: two writes within the same instant can still
  race; closing it needs a version check inside `admin_landing_save` / `admin_landing_publish`.
- **Office actions and in-house technicians:** office pages refuse in-house technicians on the server; the office
  actions behind them rely on the existing database role checks (unchanged by this release).
- **Job applications:** re-applying to a job resets a previously rejected application to "applied" (`apply_job`
  upsert; database change, not in this release).

## 5. Non-destructive rollback (keeps all data)
In reverse order, as needed: `…brand_overrides_disable.sql` → `…room_floor_plans_disable.sql` (also
`select cron.unschedule('plans-cleanup')` if it was ever scheduled) → `…room_run_of_show_disable.sql` →
`…workspaces_flag_disable.sql` → `…create_brief_planner_rollback.sql` (restores the original `create_brief` exactly,
checksum `320bff1b…`; no data change). With flags off, the app hides every new feature; no code revert is required.
The `_rollback.sql` files that drop tables or columns are **destructive** and need founder approval and the backup above.
