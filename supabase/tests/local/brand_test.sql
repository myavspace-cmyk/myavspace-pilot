-- Branding Phase B: flag, permissions, input validation, normalization, audit, and direct-write bypass (local throwaway DB).
\set ON_ERROR_STOP 1
\set A1 '00000000-0000-0000-0000-0000000000a1'
\set A2 '00000000-0000-0000-0000-0000000000a2'
\set A3 '00000000-0000-0000-0000-0000000000a3'
\set O1 '00000000-0000-0000-0000-0000000000f1'
\set O2 '00000000-0000-0000-0000-0000000000f2'
insert into auth.users values (:'A1'), (:'A2'), (:'A3');
insert into public.profiles values (:'A1', 'Ana'), (:'A2', 'Ben'), (:'A3', 'Cy');
insert into public.orgs values (:'O1', 'Northwind', 'production'), (:'O2', 'Lakeside', 'labor');
-- A1 admin of O1; A2 member (not admin) of O1; A3 admin of O2
insert into public.memberships values (:'O1', :'A1', 'admin', null), (:'O1', :'A2', 'member', null), (:'O2', :'A3', 'admin', null);
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', u)::text, true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c then raise notice 'PASS %', m; else raise exception 'FAIL %', m; end if; end $$;
create function pg_temp.fails(q text, pat text, m text) returns void language plpgsql as $$ begin execute q; raise exception 'FAIL % (no error)', m; exception when others then
  if sqlerrm like 'FAIL %' then raise; end if; if sqlerrm !~* pat then raise exception 'FAIL % (wrong error: %)', m, sqlerrm; end if; raise notice 'PASS %', m; end $$;

-- flag off (allow_users can't override)
update public.feature_flags set allow_users = array[:'A1'::uuid] where key = 'brand_overrides';
begin; select pg_temp.as_user(:'A1');
  select pg_temp.fails(format($$select public.set_org_accent(%L, '#1E88E5')$$, :'O1'), 'off', 'flag off: company color refused');
  select pg_temp.fails($$select public.set_my_accent('personal', '#1E88E5')$$, 'off', 'flag off: personal color refused');
rollback;
update public.feature_flags set status = 'on', allow_users = '{}' where key = 'brand_overrides';

-- company color: admin of that company only; normalized; audited
begin; select pg_temp.as_user(:'A1'); select public.set_org_accent(:'O1', '  #1e88e5 '); commit; reset role;
select pg_temp.ok((select accent_color from public.orgs where id = :'O1') = '#1E88E5', 'admin sets company color (normalized to upper case)');
select pg_temp.ok(exists (select 1 from public.activity where action = 'org_accent_changed' and actor = :'A1'), 'company color change audited');
begin; select pg_temp.as_user(:'A2'); select pg_temp.fails(format($$select public.set_org_accent(%L, '#2E7D32')$$, :'O1'), 'Only a company admin', 'non-admin member refused'); rollback;
begin; select pg_temp.as_user(:'A3'); select pg_temp.fails(format($$select public.set_org_accent(%L, '#2E7D32')$$, :'O1'), 'Only a company admin', 'admin of another company refused'); rollback;
begin; set local role anon; select pg_temp.fails(format($$select public.set_org_accent(%L, '#2E7D32')$$, :'O1'), 'permission denied', 'anon has no execute'); rollback;

-- input validation
begin; select pg_temp.as_user(:'A1');
  select pg_temp.fails(format($$select public.set_org_accent(%L, %L)$$, :'O1', bad), 'readable', 'rejected input: ' || bad)
    from unnest(array['#FFF', 'rgb(0,0,0)', 'url(x)', '#1E88E5;}', 'red', '#1E88E5 !important', '#FFFF00', '#FAFAFA', '<script>']) bad;
  select public.set_org_accent(:'O1', null);
  select pg_temp.ok((select accent_color from public.orgs where id = :'O1') is null, 'clearing returns to the brand');
commit; reset role;

-- personal color: self only
begin; select pg_temp.as_user(:'A2'); select public.set_my_accent('personal', '#2e7d32'); commit; reset role;
select pg_temp.ok((select accent_source || accent_color from public.profiles where id = :'A2') = 'personal#2E7D32', 'user sets own source and color');
select pg_temp.ok((select accent_color is null and accent_source = 'company' from public.profiles where id = :'A1'), 'other users untouched');
begin; select pg_temp.as_user(:'A2'); select pg_temp.fails($$select public.set_my_accent('admin', null)$$, 'Choose brand', 'bad source rejected'); rollback;

-- direct writes denied even on the user's own row (own-row policy exists; column privileges do not)
begin; select pg_temp.as_user(:'A2');
  select pg_temp.fails(format($$update public.profiles set accent_color = '#000000' where id = %L$$, :'A2'), 'permission denied', 'direct own accent_color update denied');
  select pg_temp.fails(format($$update public.profiles set accent_source = 'brand' where id = %L$$, :'A2'), 'permission denied', 'direct own accent_source update denied');
  select pg_temp.fails(format($$insert into public.profiles (id, full_name) values (%L, 'x') on conflict (id) do update set accent_color = '#000000'$$, :'A2'), 'permission denied', 'insert ... on conflict do update denied');
  select pg_temp.fails(format($$update public.orgs set accent_color = '#000000' where id = %L$$, :'O1'), 'permission denied', 'direct org accent update denied');
  update public.profiles set full_name = 'Benjamin' where id = :'A2';
commit; reset role;
select pg_temp.ok((select full_name from public.profiles where id = :'A2') = 'Benjamin', 'ordinary profile edits still work (regression)');
select pg_temp.ok(not has_column_privilege('authenticated', 'public.profiles', 'accent_color', 'UPDATE') and not has_column_privilege('authenticated', 'public.orgs', 'accent_color', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.profiles', 'UPDATE') and not has_table_privilege('authenticated', 'public.orgs', 'UPDATE'), 'no table- or column-level write path to accent columns');
