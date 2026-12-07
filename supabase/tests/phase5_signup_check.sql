-- SUPERSEDED Dec 6 by open sign-up (20261206230000_open_signup.sql): companies and freelancers no longer wait for approval. Use open_signup_check.sql instead.
-- Phase 5 sign-up check. Safe on LIVE: everything rolls back. Apply 20261206170000_phase5_signup.sql and 20261206200000_signup_no_email_probe.sql first.
-- Expected (Dec 6, 2026): search=1 short_search=0 dup_pending_quiet=true existing_user_quiet=true dup_company_blocked=true
--   anon_cant_read=true jamie_sees=2 jamie_todo=2 jamie_cant_join_decide=true casey_sees=0 riley_sees=1 riley_todo=1 riley_notif=1
--   join=approved/member first_signin=admin phone=555-0100 city=Denver declined_cant_signin=true (org_created=0 only because Jamie can't see orgs)
begin;
do $t$
declare jamie uuid := (select id from public.profiles where email = 'admin.jamie@example.com');
  riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d'; casey uuid := (select id from public.profiles where email = 'outsider.casey@example.com');
  bl uuid := 'b6d25ddb-dc2f-46c3-92ff-b5e2f48a2a5a'; n int; out text := ''; ok boolean; rid uuid; st text; newuser uuid := gen_random_uuid(); org uuid;
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from public.signup_company_search('brigh'); out := out || 'search=' || n;
  select count(*) into n from public.signup_company_search('br'); out := out || ' short_search=' || n;
  perform public.submit_signup('company', 'qa.newco@example.com', 'Quinn Ames', '555-0100', 'Denver', 'QA Signup Sound Co', 'production', null, 'We rent audio');
  perform public.submit_signup('join', 'qa.coworker@example.com', 'Pat Lee', null, null, null, null, bl, null);
  perform public.submit_signup('freelancer', 'qa.freelance@example.com', 'Robin Diaz', '555-0101', 'Chicago', null, null, null, 'A1 and V1');
  -- existing emails get the same quiet "sent" answer and no new request (no email probing)
  ok := false; begin perform public.submit_signup('company', 'qa.newco@example.com', 'Quinn Ames', null, null, 'Other', 'labor', null, null); ok := true; exception when others then ok := false; end;
  perform set_config('role', 'postgres', true); out := out || ' dup_pending_quiet=' || (ok and (select count(*) from public.signup_requests where email = 'qa.newco@example.com') = 1); perform set_config('role', 'anon', true);
  ok := false; begin perform public.submit_signup('freelancer', 'production.riley@example.com', 'Riley', null, null, null, null, null, null); ok := true; exception when others then ok := false; end;
  perform set_config('role', 'postgres', true); out := out || ' existing_user_quiet=' || (ok and (select count(*) from public.signup_requests where email = 'production.riley@example.com') = 0); perform set_config('role', 'anon', true);
  ok := false; begin perform public.submit_signup('company', 'qa.x@example.com', 'X Y', null, null, 'Brightline Productions', 'production', null, null); exception when others then ok := true; end; out := out || ' dup_company_blocked=' || ok;
  ok := false; begin select count(*) into n from public.signup_requests; exception when others then ok := true; end; out := out || ' anon_cant_read=' || ok;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', jamie, 'role', 'authenticated')::text, true);
  select count(*) into n from public.signup_requests where status = 'pending'; out := out || ' | jamie_sees=' || n;
  select count(*) into n from public.action_items() where kind = 'signup_review'; out := out || ' jamie_todo=' || n;
  select id into rid from public.signup_requests where email = 'qa.newco@example.com';
  perform public.decide_signup(rid, true, null, null);
  select created_org into org from public.signup_requests where id = rid;
  select count(*) into n from public.orgs where id = org and kind = 'production'; out := out || ' org_created=' || n;
  select id into rid from public.signup_requests where email = 'qa.freelance@example.com';
  perform public.decide_signup(rid, false, null, 'QA decline');
  ok := false; begin perform public.decide_signup((select id from public.signup_requests where email = 'qa.coworker@example.com'), true, 'member', null); exception when others then ok := true; end; out := out || ' jamie_cant_join_decide=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', casey, 'role', 'authenticated')::text, true);
  select count(*) into n from public.signup_requests; out := out || ' | casey_sees=' || n;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select count(*) into n from public.signup_requests; out := out || ' riley_sees=' || n;
  select count(*) into n from public.action_items() where kind = 'join_review'; out := out || ' riley_todo=' || n;
  select count(*) into n from public.notifications where user_id = riley and kind = 'signup_join'; out := out || ' riley_notif=' || n;
  perform public.decide_signup((select id from public.signup_requests where email = 'qa.coworker@example.com'), true, 'member', null);
  select status || '/' || granted_role into st from public.signup_requests where email = 'qa.coworker@example.com'; out := out || ' join=' || st;
  -- first sign-in of the approved company admin
  perform set_config('role', 'postgres', true);
  insert into auth.users (id, email, aud, role, instance_id) values (newuser, 'qa.newco@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  select m.role || ' phone=' || coalesce(p.phone, 'null') || ' city=' || coalesce(p.city, 'null') into st from public.memberships m join public.profiles p on p.id = m.user_id where m.user_id = newuser and m.org_id = org;
  out := out || ' | first_signin=' || coalesce(st, 'NO MEMBERSHIP');
  ok := false; begin insert into auth.users (id, email, aud, role, instance_id) values (gen_random_uuid(), 'qa.freelance@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); exception when others then ok := true; end;
  out := out || ' declined_cant_signin=' || ok;
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
