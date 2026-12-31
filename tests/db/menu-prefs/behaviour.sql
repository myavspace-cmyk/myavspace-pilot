create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
create or replace function pg_temp.err(n text, q text, want text) returns void language plpgsql as $$
declare m text;
begin
  begin execute q; m := null; exception when others then m := sqlerrm; end;
  perform pg_temp.ok(n || coalesce(' [' || m || ']', ''), case when want is null then m is null else position(want in coalesce(m, '')) > 0 end);
end $$;
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.err('M1 a user saves their own order', $q$select public.my_menu_save('production', array['/crew','/find','/schedule','/data'], array['/data'])$q$, null);
select pg_temp.ok('M1b and reads it back', public.my_menu_prefs() = '{"production": {"order": ["/crew", "/find", "/schedule", "/data"], "hidden": ["/data"]}}'::jsonb);
select pg_temp.err('M1c saving again replaces it (one row per workstation)', $q$select public.my_menu_save('production', array['/find','/crew'], '{}')$q$, null);
select pg_temp.ok('M1d', (select count(*) from public.user_menu_prefs where user_id = auth.uid()) = 1
  and public.my_menu_prefs() -> 'production' -> 'order' = '["/find", "/crew"]'::jsonb);
select public.my_menu_save('freelancer', array['/gigs','/jobs'], '{}');
set test.uid = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.ok('M2 another user sees none of it', public.my_menu_prefs() = '{}'::jsonb);
select public.my_menu_save('production', array['/data'], '{}');
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.ok('M3 and saving theirs leaves the first user untouched', public.my_menu_prefs() -> 'production' -> 'order' = '["/find", "/crew"]'::jsonb);
select pg_temp.err('M4a unknown workstation refused', $q$select public.my_menu_save('platform', array['/a'], '{}')$q$, 'Unknown workstation');
select pg_temp.err('M4b web address refused', $q$select public.my_menu_save('production', array['https://evil.example'], '{}')$q$, 'Invalid menu item');
select pg_temp.err('M4c protocol-relative path refused', $q$select public.my_menu_save('production', array['//evil.example'], '{}')$q$, 'Invalid menu item');
select pg_temp.err('M4d query string refused', $q$select public.my_menu_save('production', array['/schedule?mode=crew'], '{}')$q$, 'Invalid menu item');
select pg_temp.err('M4e empty entry refused', $q$select public.my_menu_save('production', array[null::text], '{}')$q$, 'Invalid menu item');
select pg_temp.err('M4f duplicates refused', $q$select public.my_menu_save('production', array['/crew','/crew'], '{}')$q$, 'Duplicate menu item');
select pg_temp.err('M4g hidden must be in the order', $q$select public.my_menu_save('production', array['/crew'], array['/find'])$q$, 'Hidden items must be in the order');
select pg_temp.err('M4h at most 60', format('select public.my_menu_save(%L, %L::text[], %L)', 'production', (select array_agg('/p' || g) from generate_series(1, 61) g), '{}'), 'Too many menu items');
select pg_temp.ok('M4i nothing refused was saved', public.my_menu_prefs() -> 'production' -> 'order' = '["/find", "/crew"]'::jsonb);
set test.uid = '';
select pg_temp.err('M5 not signed in: saving refused', $q$select public.my_menu_save('production', array['/a'], '{}')$q$, 'Sign in first');
select pg_temp.err('M5b not signed in: reset refused', $q$select public.my_menu_reset('production')$q$, 'Sign in first');
select pg_temp.ok('M5c not signed in: reading gives nothing', public.my_menu_prefs() = '{}'::jsonb);
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select public.my_menu_reset('production');
select pg_temp.ok('M6 reset clears only that workstation, for that user', public.my_menu_prefs() = '{"freelancer": {"order": ["/gigs", "/jobs"], "hidden": []}}'::jsonb
  and (select count(*) from public.user_menu_prefs where workstation = 'production') = 1);
select pg_temp.ok('M7 no direct table access for signed-in users or the public',
  not has_table_privilege('authenticated', 'public.user_menu_prefs', 'select') and not has_table_privilege('authenticated', 'public.user_menu_prefs', 'insert')
  and not has_table_privilege('authenticated', 'public.user_menu_prefs', 'update') and not has_table_privilege('anon', 'public.user_menu_prefs', 'select'));
select pg_temp.ok('M8 signed-in users can use the three functions; the public cannot',
  has_function_privilege('authenticated', 'public.my_menu_prefs()', 'execute') and has_function_privilege('authenticated', 'public.my_menu_save(text,text[],text[])', 'execute')
  and has_function_privilege('authenticated', 'public.my_menu_reset(text)', 'execute') and not has_function_privilege('anon', 'public.my_menu_prefs()', 'execute')
  and not has_function_privilege('anon', 'public.my_menu_save(text,text[],text[])', 'execute') and not has_function_privilege('anon', 'public.my_menu_reset(text)', 'execute'));
select pg_temp.ok('M9 row security on; functions are security definer with an empty search_path',
  (select relrowsecurity from pg_class where oid = 'public.user_menu_prefs'::regclass)
  and (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('my_menu_prefs','my_menu_save','my_menu_reset')));
delete from auth.users where id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.ok('M10 deleting an account deletes its menu order', (select count(*) from public.user_menu_prefs where user_id = '00000000-0000-0000-0000-0000000000b2') = 0);
