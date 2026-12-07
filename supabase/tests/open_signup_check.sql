-- Open sign-up check. Safe on LIVE: everything rolls back. Apply 20261206230000_open_signup.sql first.
-- Expected (Dec 6, 2026): company=admin/approved freelancer=independent/approved join_invite=independent join=pending
--   riley_told=1 existing_quiet=0 jordan_join=pending | jordan_in=member newjoin_invite=member | newjoin_first=member
--   newco_first=admin no_pending_left=0
begin;
do $t$
declare riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d'; jordan uuid := (select id from public.profiles where email = 'tech.jordan@example.com');
  bl uuid := 'b6d25ddb-dc2f-46c3-92ff-b5e2f48a2a5a'; n int; out text := ''; st text; u uuid;
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform public.submit_signup('company', 'qa.open.co@example.com', 'Quinn Ames', '555-0100', 'Denver', 'QA Open Sound Co', 'production', null, null);
  perform public.submit_signup('freelancer', 'qa.open.tech@example.com', 'Robin Diaz', null, 'Chicago', null, null, null, null);
  perform public.submit_signup('join', 'qa.open.join@example.com', 'Pat Lee', '555-0102', null, null, null, bl, null);
  perform public.submit_signup('freelancer', 'production.riley@example.com', 'Riley', null, null, null, null, null, null);
  perform public.submit_signup('join', 'tech.jordan@example.com', 'Jordan Reyes', null, null, null, null, bl, null);
  perform set_config('role', 'postgres', true);
  select i.role || '/' || s.status into st from public.pilot_invites i join public.signup_requests s on s.email = i.email
    join public.orgs o on o.id = i.org_id and o.name = 'QA Open Sound Co' where i.email = 'qa.open.co@example.com'; out := out || 'company=' || coalesce(st, 'MISSING');
  select case when i.independent then 'independent' else 'not' end || '/' || s.status into st from public.pilot_invites i join public.signup_requests s on s.email = i.email where i.email = 'qa.open.tech@example.com'; out := out || ' freelancer=' || coalesce(st, 'MISSING');
  select case when independent and org_id is null then 'independent' else 'wrong' end into st from public.pilot_invites where email = 'qa.open.join@example.com'; out := out || ' join_invite=' || coalesce(st, 'MISSING');
  select status into st from public.signup_requests where email = 'qa.open.join@example.com'; out := out || ' join=' || coalesce(st, 'MISSING');
  select count(*) into n from public.notifications where user_id = riley and title like 'Pat Lee asked to join%'; out := out || ' riley_told=' || n;
  select count(*) into n from public.signup_requests where email = 'production.riley@example.com'; out := out || ' existing_quiet=' || n;
  select status into st from public.signup_requests where email = 'tech.jordan@example.com' and org_id = bl; out := out || ' jordan_join=' || coalesce(st, 'MISSING');
  -- Riley (Brightline admin) confirms both
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  perform public.decide_signup((select id from public.signup_requests where email = 'tech.jordan@example.com' and org_id = bl), true, 'member', null);
  perform public.decide_signup((select id from public.signup_requests where email = 'qa.open.join@example.com'), true, 'member', null);
  perform set_config('role', 'postgres', true);
  select role into st from public.memberships where user_id = jordan and org_id = bl; out := out || ' | jordan_in=' || coalesce(st, 'NONE');
  select role into st from public.pilot_invites where email = 'qa.open.join@example.com' and org_id = bl and not independent; out := out || ' newjoin_invite=' || coalesce(st, 'NONE');
  -- first sign-ins
  u := gen_random_uuid();
  insert into auth.users (id, email, aud, role, instance_id) values (u, 'qa.open.join@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  select role into st from public.memberships where user_id = u and org_id = bl; out := out || ' | newjoin_first=' || coalesce(st, 'NONE');
  u := gen_random_uuid();
  insert into auth.users (id, email, aud, role, instance_id) values (u, 'qa.open.co@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  select m.role into st from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = u and o.name = 'QA Open Sound Co'; out := out || ' newco_first=' || coalesce(st, 'NONE');
  select count(*) into n from public.signup_requests where status = 'pending' and kind in ('company','freelancer'); out := out || ' no_pending_left=' || n;
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
