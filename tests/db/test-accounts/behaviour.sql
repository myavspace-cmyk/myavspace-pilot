\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$ begin
  if c is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('test.uid', coalesce(u::text, ''), false); end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return ''; exception when others then return sqlerrm; end $$;
insert into public.pilot_invites (email, independent) values ('boss@x.co', true), ('help@x.co', true), ('real@x.co', true);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'boss@x.co'), ('00000000-0000-0000-0000-0000000000b2', 'help@x.co'),
  ('00000000-0000-0000-0000-0000000000c3', 'real@x.co') ;
\set SA '00000000-0000-0000-0000-0000000000a1'
\set SUP '00000000-0000-0000-0000-0000000000b2'
\set REAL '00000000-0000-0000-0000-0000000000c3'
insert into public.admin_members values (:'SA', 'super_admin', '{}', true), (:'SUP', 'support_admin', '{support}', true);
insert into public.orgs (id, name, kind, listed) values ('10000000-0000-0000-0000-000000000001', 'Real Prod', 'production', true);

-- T1 setup is Super Admin only, needs a fresh sign-in, is audited, and pre-invites the six sample addresses
select pg_temp.as_user(:'SUP'); set role authenticated;
select pg_temp.ok(pg_temp.err('select public.test_account_authorize(''setup'', null)') like 'ADMIN_DENIED%', 'T1a support admin cannot set up');
reset role; select pg_temp.as_user(:'REAL'); set role authenticated;
select pg_temp.ok(pg_temp.fails('select public.test_account_authorize(''setup'', null)'), 'T1b a normal user cannot set up');
reset role; update public.admin_members set fresh = false where user_id = :'SA';
select pg_temp.as_user(:'SA'); set role authenticated;
select pg_temp.ok(pg_temp.err('select public.test_account_authorize(''setup'', null)') like 'REAUTH_REQUIRED%', 'T1c setup needs a fresh sign-in');
reset role; update public.admin_members set fresh = true where user_id = :'SA';
select pg_temp.as_user(:'SA'); set role authenticated;
create temp table s1 as select public.test_account_authorize('setup', null) j;
reset role;
select pg_temp.ok(jsonb_array_length((select j->'missing' from s1)) = 6 and (select count(*) from public.pilot_invites where email like 'mavs-test-%@example.com') = 6, 'T1d six sample addresses invited');
select pg_temp.ok((select count(*) from public.admin_audit where action = 'test_accounts.setup') = 1, 'T1e setup audited');

-- T2 the edge function creates each sign-in (service role) and finishes it
set role service_role;
select pg_temp.ok(pg_temp.fails(format('select public.test_account_finish(''production'', %L, %L)', :'REAL', :'SA')), 'T2a finish refuses a real account');
reset role;
do $$ declare k text; e text; u uuid; begin
  for k, e in select ws_key, email from public.test_account_catalog() loop
    insert into auth.users (email) values (e) returning id into u;
    set local role service_role;
    perform public.test_account_finish(k, u, '00000000-0000-0000-0000-0000000000a1');
    reset role;
  end loop; end $$;
select pg_temp.ok((select count(*) from public.test_accounts) = 6 and (select count(*) from public.test_orgs) = 3, 'T2b six accounts in three sample companies');
select pg_temp.ok((select bool_and(not listed) from public.orgs o join public.test_orgs t on t.org_id = o.id), 'T2c sample companies not listed');
select pg_temp.ok((select bool_and(not discoverable) and bool_and(full_name like 'Test %') from public.profiles p join public.test_accounts t on t.user_id = p.id), 'T2d sample people not discoverable, named Test');
select pg_temp.ok((select bool_and(approval = 'approved') from public.account_controls c join public.test_accounts t on t.user_id = c.user_id), 'T2e sample accounts approved');
select pg_temp.ok((select count(*) from public.memberships m join public.test_accounts t on t.user_id = m.user_id where t.ws_key = 'labor_department' and m.department = 'labor' and m.role = 'member') = 1, 'T2f labor department member');
select pg_temp.ok((select count(*) from public.labor_roster r join public.test_accounts t on t.user_id = r.user_id where t.ws_key = 'staff' and r.staff) = 1
  and (select count(*) from public.memberships m join public.test_accounts t on t.user_id = m.user_id where t.ws_key = 'freelancer') = 0, 'T2g staff on in-house roster; freelancer has no company');
select pg_temp.ok((select count(*) from public.memberships m join public.test_accounts t on t.user_id = m.user_id where m.role = 'admin') = 3, 'T2h three company admins (labor, production, planner)');
set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.test_account_finish(''production'', %L, %L)', :'REAL', :'SA')), 'T2i signed-in users cannot call finish');
reset role;

-- T3 switching: Super Admin or Support permission, fresh, audited, only catalog accounts
select pg_temp.as_user(:'SUP'); set role authenticated;
create temp table w1 as select public.test_account_authorize('switch', 'production') j;
select pg_temp.ok(pg_temp.err('select public.test_account_authorize(''switch'', ''nope'')') like '%not set up%', 'T3a unknown account refused');
reset role; select pg_temp.as_user(:'REAL'); set role authenticated;
select pg_temp.ok(pg_temp.fails('select public.test_account_authorize(''switch'', ''production'')'), 'T3b a normal user cannot switch');
reset role;
select pg_temp.ok((select j->>'email' from w1) = 'mavs-test-production@example.com', 'T3c support admin gets only the sample address');
select pg_temp.ok((select count(*) from public.admin_audit where action = 'test_accounts.switch' and admin_id = :'SUP') = 1, 'T3d switch audited');
update public.admin_members set fresh = false where user_id = :'SUP';
select pg_temp.as_user(:'SUP'); set role authenticated;
select pg_temp.ok(pg_temp.err('select public.test_account_authorize(''switch'', ''production'')') like 'REAUTH_REQUIRED%', 'T3e switch needs a fresh sign-in');
select pg_temp.ok(jsonb_array_length(public.test_accounts_status()) = 6 and (select bool_and((x->>'ready')::boolean) from jsonb_array_elements(public.test_accounts_status()) x), 'T3f status lists all six ready');
reset role;

-- T4 isolation from real accounts
insert into public.events (id, name) values ('20000000-0000-0000-0000-000000000001', 'Show');
insert into public.staffing_requests (id, position) values ('30000000-0000-0000-0000-000000000001', 'A1');
insert into public.gigs (event_id, request_id, labor_org) select '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', org_id from public.test_orgs where kind = 'labor';
insert into public.gigs (event_id, request_id, labor_org) values ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', null);
insert into public.jobs (org_id, title) select org_id, 'Test job' from public.test_orgs where kind = 'production';
insert into public.jobs (org_id, title) values ('10000000-0000-0000-0000-000000000001', 'Real job');
insert into public.classes (org_id, title) select org_id, 'Test class' from public.test_orgs where kind = 'production';
insert into public.classes (org_id, title) values ('10000000-0000-0000-0000-000000000001', 'Real class');
insert into public.posts (org_id, body) select org_id, 'test post' from public.test_orgs where kind = 'labor';
insert into public.posts (org_id, body) values (null, 'platform post');
select pg_temp.as_user(:'REAL'); set role authenticated;
select pg_temp.ok((select count(*) from public.jobs) = 1 and (select title from public.jobs) = 'Real job', 'T4a real users don''t see sample jobs');
select pg_temp.ok((select count(*) from public.classes) = 1 and (select count(*) from public.list_classes()) = 1, 'T4b ...or sample classes (table and listing)');
select pg_temp.ok((select count(*) from public.posts) = 1, 'T4c ...or sample posts; platform posts still show');
select pg_temp.ok((select count(*) from public.gigs) = 1 and (select count(*) from public.open_gigs()) = 0, 'T4d ...or sample gigs');
reset role;
select pg_temp.as_user((select user_id from public.test_accounts where ws_key = 'freelancer')); set role authenticated;
select pg_temp.ok((select count(*) from public.jobs) = 2 and (select count(*) from public.classes) = 2 and (select count(*) from public.open_gigs()) = 1, 'T4e test accounts see sample and real items');
select pg_temp.ok(public.my_test_account() = 'Freelancers', 'T4f banner label for the test account');
reset role; select pg_temp.as_user(:'REAL'); set role authenticated;
select pg_temp.ok(public.my_test_account() is null, 'T4g no banner for real accounts');
reset role; select pg_temp.as_user(:'SA'); set role authenticated; select set_config('test.admin_session', 'on', false);
select pg_temp.ok((select count(*) from public.jobs) = 2, 'T4h admins in an admin session still see everything (moderation)');
select set_config('test.admin_session', '', false);
reset role;

-- T5 email to sample accounts is never sent
insert into public.email_outbox (type_key, user_id, to_email) select 'generic', user_id, 'x@y.z' from public.test_accounts where ws_key = 'production';
insert into public.email_outbox (type_key, user_id, to_email) values ('generic', null, 'mavs-test-planner@example.com'), ('generic', :'REAL', 'real@x.co');
select pg_temp.ok((select count(*) from public.email_outbox where status = 'skipped' and skip_reason = 'Test account') = 2
  and (select status from public.email_outbox where to_email = 'real@x.co') = 'queued', 'T5 sample email skipped, real email queued');

-- T6 grants
set role anon;
select pg_temp.ok(pg_temp.fails('select public.test_accounts_status()') and pg_temp.fails('select public.my_test_account()'), 'T6a signed-out visitors can''t call anything');
reset role; set role authenticated;
select pg_temp.ok(pg_temp.fails('select * from public.test_accounts') and pg_temp.fails('select public.is_test_user(auth.uid())'), 'T6b no direct table or helper access');
reset role;
