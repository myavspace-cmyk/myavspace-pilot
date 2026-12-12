-- READ-ONLY release preflight for the pilot. Run before applying the release migrations; every row must be ok = true.
-- It changes nothing (SELECT only). Checks that the database is in the state the migrations were written and tested for.
select * from (values
  ('no table-level write grant on orgs/profiles (brand migration precondition)',
     not (has_table_privilege('authenticated','public.orgs','INSERT') or has_table_privilege('authenticated','public.orgs','UPDATE')
       or has_table_privilege('authenticated','public.profiles','INSERT') or has_table_privilege('authenticated','public.profiles','UPDATE')
       or has_table_privilege('anon','public.orgs','INSERT') or has_table_privilege('anon','public.orgs','UPDATE')
       or has_table_privilege('anon','public.profiles','INSERT') or has_table_privilege('anon','public.profiles','UPDATE'))),
  ('create_brief is the original (checksum 320bff1b...)',
     (select md5(prosrc) = '320bff1bb2b754fc6f2ae8e75bc1732c' from pg_proc where proname = 'create_brief' and pronamespace = 'public'::regnamespace)),
  ('release functions not present yet',
     not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in
       ('feature_on','ws_target_orgs','ros_room_save','room_plan_reserve','set_org_accent','create_brief_for','create_brief_internal'))),
  ('release tables/columns not present yet',
     to_regclass('public.event_rooms') is null and to_regclass('public.room_plans') is null
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and
       ((table_name = 'events' and column_name = 'timezone') or (table_name = 'staffing_requests' and column_name = 'room_id')
        or (table_name in ('orgs','profiles') and column_name in ('accent_color','accent_source'))))),
  ('release flags not present yet (they are created OFF)',
     not exists (select 1 from public.feature_flags where key in ('workspaces','ros','floor_plans','brand_overrides'))),
  ('room-plans bucket not present yet', not exists (select 1 from storage.buckets where id = 'room-plans')),
  ('no floor-plans cleanup job scheduled', not exists (select 1 from pg_namespace where nspname = 'cron')
     or not exists (select 1 from cron.job where jobname = 'plans-cleanup')),
  ('feature_enabled() present (used by feature_on)', exists (select 1 from pg_proc where proname = 'feature_enabled' and pronamespace = 'public'::regnamespace))
) as t(check_name, ok);
