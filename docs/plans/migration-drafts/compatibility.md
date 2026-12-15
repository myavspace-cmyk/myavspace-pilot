# Deployment compatibility and migration-history plan (stages 0–6)

Nothing here has been applied anywhere real. Every result below comes from the local full schema (`tests/fullschema/` in #49) and from read-only lookups on the pilot (2026-12-14).

## 1. Full-schema evidence: local versus pilot
| Object | Local (repo migrations) vs pilot | Notes |
|---|---|---|
| Columns, RLS flags, policies, indexes (321), constraints (620), triggers (88), function grants | Identical | |
| Table grants | Identical apart from `MAINTAIN` | Postgres 17 has that privilege; the local harness runs Postgres 16 |
| Function bodies (476) | 475 identical once comments are ignored | 32 functions differ **only in comments**: the pilot copies were run without them. The one real difference is `admin_overview()`, where the repo version declares an unused `today` variable (cosmetic). |
| `auth`, `storage`, `cron`, `net`, `vault` | Stand-ins | GoTrue, PostgREST and Storage are tested in #49, not here |
| Migration history | Main: 68 files. #55: 72 files, matching the pilot's 72 records one to one | Read 2026-12-14. The pilot's latest version is `20261210165416`, so no new records since #55 was written. |
| Main's 68 files vs #55's 72 files | Same schema apart from comments in `admin_reports()`, where #55 matches the pilot exactly | #55 is the accurate history |

## 2. Migration history: how stages 0–6 enter it (the #55 process)
1. **#55 merges first.** It brings the repo to 72 files matching production one to one, with the unit test `migration-history.test.mjs` guarding it.
2. **Each approved stage then becomes one new file** in `supabase/migrations/`, versioned after `20261210165416`, in this order:

   | Order | File name |
   |---|---|
   | 0 | `<v>_financial_privacy.sql` |
   | 1 | `<v>_time_foundation.sql`, with the reviewed pilot mapping folded into the same file so it is one transaction |
   | 2 | `<v>_booking_protection.sql` |
   | 3 | `<v>_finance_integrity.sql` |
   | 4 | `<v>_gear_readiness.sql` |
   | 5 | `<v>_rooms_run_of_show.sql` |
   | 6 | `<v>_confidential_events_profiles.sql` |

3. **Each file is applied through the normal Supabase migration path,** which records it in `schema_migrations`. `prod-migration-history.json` then gets a new capture, so the #55 test keeps the two in step.
4. **No stage is written as a migration file until it is approved.** The drafts stay in `docs/plans/` so no tool can apply them.

## 3. Old and new app versions during deployment
**Rule:** for every stage, the **database goes first** and must work with the app that is live at that moment.

**How it was checked:** every `rpc("name", {args})` call in the app was extracted (431 distinct calls on main) and checked to resolve to exactly one database function.
- **Today's app on the new database (stages 0–6 applied):** 418 of 431 resolve.
- **Today's app on today's database:** 417 of 431 resolve.
- **The remaining 13 are identical on both:** they build their arguments dynamically, so the checker can't parse them, and none of their functions is touched by any stage.
- **Each open PR on both schemas:** #60, #61, #56, #53 and #63 all give the same result on the old and new database.

| Stage | Today's app → new database | New app → old database | Ship order |
|---|---|---|---|
| 0 | Works. The app in #62 calls `sees_client_finance` and treats "missing" as no access, which fails closed. | Works: fails closed (techs get no finance) | App (#62) then database, same window |
| 1 | **Works.** `create_brief` with 10 arguments still creates the brief, with no zone. Awarding it asks for a zone first. Verified: `select_quote_request` refuses, `set_brief_time_zone` sets the zone, then the award succeeds and the event gets the zone. A bad zone is refused. | **Breaks.** A call with 11 arguments to today's database: function not found (verified). | **Database first,** then the app that sends the zone |
| 2 | Works. `respond_offer`, `send_offer` and their new parameters all have defaults. Old calls can now be refused for overlaps; that is the intended protection. | Breaks for the new parameters | Database first |
| 3 | Works (`save_invoice.p_credit_for` defaults to null) | Breaks for credit notes | Database first |
| 4 | Works (new functions only, plus a guard trigger) | New readiness view missing | Database first |
| 5 | Works (new tables; the text `room` column is untouched) | Rooms pages missing | Database first |
| 6 | Works (`pro_profile` has a 3-argument wrapper with `p_token` defaulting to null) | Share links missing | Database first |

**Signature changes:** each one drops the old function in the same transaction, so PostgREST can never see two candidates. The checker confirms exactly one match for every old call.

**Old signature → new signature:**
- `create_brief`: +`p_time_zone` (default null)
- `respond_offer`: +`p_tbd_agree` (default false)
- `send_offer`: +`p_urgency` (default `standard`)
- `save_invoice`: +`p_credit_for` (default null)
- `pro_profile`: +`p_token` (default null)

**Schema changes an old app can meet:**
- `events.time_zone` becomes NOT NULL, but events are only created inside `select_quote_request`, which now sets it.
- `staffing_requests.call_time` can be null, but only for TBD positions that the new app creates.
- New offer statuses `expired` and `cancelled`: the old app shows them as their raw status until the new app ships. This is display only.

**No stage drops or renames a column the app reads.**

## 4. Re-verified after this round's changes
- **Stage 1 `create_brief`:** made transition-safe. Stages 2–6 re-ran on the rebuilt chain with results identical to those recorded; in stage 3, only the order of two simultaneous sends differs, with the same outcome.
- **`btree_gist`:** now installed into the `extensions` schema rather than `public`, following Supabase's advisor rule. Verified: 0 `gbt_*` functions in `public`, and the booking exclusion constraint still works.
- **Migration 0:** the preflight passes on a clean copy, and aborts with nothing applied on a re-run, a changed function or a changed policy.
