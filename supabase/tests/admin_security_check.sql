-- Admin security checks. Run after the migration inside a transaction that is rolled back (ends with TESTRESULT).
create function pg_temp.act(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  if p_user is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'session_id', p_session)::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
end $$;
grant execute on function pg_temp.act(uuid, uuid) to anon, authenticated;

create function pg_temp.fails(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ALLOWED'; exception when others then return 'denied: ' || left(sqlerrm, 70); end $$;
grant execute on function pg_temp.fails(text) to anon, authenticated;

do $$
declare jamie uuid; sam uuid; riley uuid; js uuid := gen_random_uuid(); js2 uuid := gen_random_uuid(); ss uuid := gen_random_uuid(); rs uuid := gen_random_uuid();
  out jsonb := '{}'; tok text; v text; boot text;
begin
  select id into jamie from auth.users where email = 'admin.jamie@example.com';
  select id into sam from auth.users where email = 'tech.sam@example.com';
  select id into riley from auth.users where email = 'production.riley@example.com';
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent, ip) values
    (js, jamie, now(), now(), 'aal1', 'TestBrowser/1', '10.0.0.1'), (ss, sam, now(), now(), 'aal1', 'TestBrowser/2', '10.0.0.2'),
    (rs, riley, now(), now(), 'aal1', 'TestBrowser/3', '10.0.0.3');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values
    (gen_random_uuid(), js, now(), now(), 'password'), (gen_random_uuid(), ss, now(), now(), 'password'), (gen_random_uuid(), rs, now(), now(), 'password');

  -- 1. Admin signed in through the normal login: no admin access until the admin sign-in starts an admin session.
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('01_state_before_admin_login', public.admin_session_state(),
    '02_accounts_before_admin_login', pg_temp.fails('select * from public.admin_accounts()'));
  out := out || jsonb_build_object('03_session_start', public.admin_session_start(), '04_state', public.admin_session_state(),
    '05_accounts_list', pg_temp.fails('select * from public.admin_accounts()'));

  -- 2. Ordinary user: no admin functions, no direct table access, can't make themselves admin.
  perform pg_temp.act(riley, rs);
  out := out || jsonb_build_object('06_user_state', public.admin_session_state(), '07_user_session_start', public.admin_session_start(),
    '08_user_admin_accounts', pg_temp.fails('select * from public.admin_accounts()'),
    '09_user_invite', pg_temp.fails('select public.admin_invite(''x@example.com'', ''super_admin'', null)'),
    '10_user_insert_admin_members', pg_temp.fails('insert into public.admin_members (user_id, role) values (auth.uid(), ''super_admin'')'),
    '11_user_read_audit', pg_temp.fails('select count(*) from public.admin_audit'),
    '12_user_set_member', pg_temp.fails(format('select public.admin_set_member(%L, ''super_admin'', null)', riley)),
    '13_user_emergency', pg_temp.fails(format('select public.emergency_admin_recovery(''a@b.c'', ''because I want it'')')),
    '14_user_claim_bad_token', pg_temp.fails('select public.admin_claim_invite(''nope'')'),
    '15_user_security_center', pg_temp.fails('select public.admin_security_center()'),
    '16_user_quiz_bank_answers', pg_temp.fails('select * from public.quiz_bank()'));

  -- 3. Anonymous (direct API with the public key).
  perform pg_temp.act(null, null);
  out := out || jsonb_build_object('17_anon_gate', pg_temp.fails('select public.admin_gate()'),
    '18_anon_accounts', pg_temp.fails('select * from public.admin_accounts()'),
    '19_anon_invite_info_bootstrap', (select row_to_json(x)::jsonb from public.admin_invite_info('x') x));
  for i in 1..4 loop perform public.admin_login_failed('admin.jamie@example.com', '203.0.113.9', 'curl', 'wrong password'); end loop;
  out := out || jsonb_build_object('20_after_4_failures_locked', public.admin_login_locked_until('admin.jamie@example.com', '203.0.113.9') is not null);
  perform public.admin_login_failed('admin.jamie@example.com', '203.0.113.9', 'curl', 'wrong password');
  out := out || jsonb_build_object('21_after_5_failures_locked', public.admin_login_locked_until('admin.jamie@example.com', '203.0.113.9') is not null,
    '22_other_address_not_locked', public.admin_login_locked_until('admin.jamie@example.com', '198.51.100.7') is not null);

  -- 4. Super Admin invites Sam as Content Admin; Sam claims it.
  perform pg_temp.act(jamie, js);
  tok := public.admin_invite('tech.sam@example.com', 'content_admin', null);
  perform pg_temp.act(sam, ss);
  out := out || jsonb_build_object('23_sam_claim', public.admin_claim_invite(tok), '24_sam_claim_again', pg_temp.fails(format('select public.admin_claim_invite(%L)', tok)),
    '25_sam_state', public.admin_session_state(), '26_sam_start', public.admin_session_start(),
    '27_sam_quiz_list', pg_temp.fails('select count(*) from public.admin_quiz_list()'),
    '28_sam_accounts', pg_temp.fails('select * from public.admin_accounts()'),
    '29_sam_set_plan', pg_temp.fails(format('select public.admin_set_plan(%L, ''none'', null, null, null, null)', riley)),
    '30_sam_invite', pg_temp.fails('select public.admin_invite(''y@example.com'', ''super_admin'', null)'),
    '31_sam_promote_self', pg_temp.fails(format('select public.admin_set_member(%L, ''super_admin'', null)', sam)),
    '32_sam_security_center', pg_temp.fails('select public.admin_security_center()'));

  -- 5. Fresh sign-in required for sensitive actions.
  execute 'reset role';
  update auth.mfa_amr_claims set updated_at = now() - interval '11 minutes', created_at = now() - interval '11 minutes' where session_id = js;
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('33_block_without_fresh_signin', pg_temp.fails(format('select public.admin_account_block(%L, true, ''x'')', riley)),
    '34_plan_without_fresh_signin', pg_temp.fails(format('select public.admin_set_plan(%L, ''none'', null, null, null, null)', riley)),
    '35_view_without_fresh_signin', pg_temp.fails('select count(*) from public.admin_accounts()'));
  execute 'reset role';
  update auth.mfa_amr_claims set updated_at = now() where session_id = js;

  -- 6. Blocking an admin denies access immediately; so does revoking.
  perform pg_temp.act(jamie, js);
  perform public.admin_account_block(sam, true, 'test block');
  perform pg_temp.act(sam, ss);
  out := out || jsonb_build_object('36_blocked_admin_state', public.admin_session_state(), '37_blocked_admin_quiz', pg_temp.fails('select count(*) from public.admin_quiz_list()'));
  perform pg_temp.act(jamie, js);
  perform public.admin_account_block(sam, false, null);
  perform public.admin_revoke(sam, 'test revoke');
  out := out || jsonb_build_object('38_revoked_sessions_left', (select count(*) from public.admin_security_center() c, jsonb_array_elements(c -> 'sessions') s where s ->> 'id' = ss::text));
  perform pg_temp.act(sam, ss);
  out := out || jsonb_build_object('39_revoked_state', public.admin_session_state());

  -- 7. Last Super Admin can't be removed.
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('40_demote_self', pg_temp.fails(format('select public.admin_set_member(%L, ''content_admin'', null)', jamie)),
    '41_revoke_self', pg_temp.fails(format('select public.admin_revoke(%L, ''x'')', jamie)));
  execute 'reset role';
  begin update public.admin_members set role = 'content_admin' where user_id = jamie; v := 'ALLOWED'; exception when others then v := 'denied: ' || left(sqlerrm, 60); end;
  out := out || jsonb_build_object('42_owner_sql_demote_last_super', v);

  -- 8. Idle lock (15 min) and unlock with a fresh check; 8-hour limit.
  update public.admin_sessions set last_seen = now() - interval '16 minutes' where session_id = js;
  update auth.mfa_amr_claims set updated_at = now() - interval '20 minutes' where session_id = js;
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('43_idle_state', public.admin_gate(), '44_idle_accounts', pg_temp.fails('select count(*) from public.admin_accounts()'),
    '45_unlock_without_fresh_check', public.admin_session_start());
  execute 'reset role';
  update auth.mfa_amr_claims set updated_at = now() where session_id = js;
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('46_unlock_with_fresh_check', public.admin_session_start(), '47_state', public.admin_session_state());
  execute 'reset role';
  update auth.sessions set created_at = now() - interval '9 hours' where id = js;
  perform pg_temp.act(jamie, js);
  out := out || jsonb_build_object('48_after_8_hours', public.admin_gate(), '49_center_after_expiry', pg_temp.fails('select public.admin_security_center()'));
  execute 'reset role';
  out := out || jsonb_build_object('50_auth_session_gone', not exists (select 1 from auth.sessions where id = js));

  -- 9. MFA: an enrolled admin needs AAL2; requirement on means admins without an authenticator must enroll.
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent) values (js2, jamie, now(), now(), 'aal1', 'TestBrowser/1');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values (gen_random_uuid(), js2, now(), now(), 'password');
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (gen_random_uuid(), jamie, 'test phone', 'totp', 'verified', now(), now(), 'x');
  perform pg_temp.act(jamie, js2);
  out := out || jsonb_build_object('51_enrolled_aal1_state', public.admin_session_state(), '52_enrolled_aal1_start', public.admin_session_start());
  execute 'reset role';
  update auth.sessions set aal = 'aal2' where id = js2;
  perform pg_temp.act(jamie, js2);
  out := out || jsonb_build_object('53_aal2_start', public.admin_session_start(), '54_aal2_state', public.admin_session_state());
  perform public.admin_set_mfa_required(true);
  execute 'reset role';
  update public.admin_members set status = 'active', role = 'account_admin', permissions = '{accounts}' where user_id = sam;
  delete from public.account_controls where user_id = sam and not blocked;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (ss, sam, now(), now(), 'aal1') on conflict (id) do nothing;
  perform pg_temp.act(sam, ss);
  out := out || jsonb_build_object('55_no_authenticator_when_required', public.admin_session_state(), '56_start_when_required', public.admin_session_start());

  -- 10. Audit log: written, readable only by Super Admin, cannot be changed.
  perform pg_temp.act(jamie, js2);
  out := out || jsonb_build_object('57_audit_actions', (select jsonb_agg(distinct action) from public.admin_audit_list('', 200)));
  execute 'reset role';
  begin update public.admin_audit set reason = 'edited'; v := 'ALLOWED'; exception when others then v := 'denied: ' || left(sqlerrm, 50); end;
  out := out || jsonb_build_object('58_owner_edit_audit', v);
  begin delete from public.admin_audit; v := 'ALLOWED'; exception when others then v := 'denied: ' || left(sqlerrm, 50); end;
  out := out || jsonb_build_object('59_owner_delete_audit', v,
    '60_alerts', (select jsonb_agg(distinct kind) from public.security_alerts),
    '61_pilot_invite_grants_admin', position('pilot_admins' in pg_get_functiondef('public.accept_pilot_invite()'::regprocedure)) > 0,
    '62_api_roles_on_admin_tables', (select count(*) from information_schema.role_table_grants where table_schema = 'public'
       and table_name in ('admin_members','admin_sessions','admin_invites','admin_login_events','security_alerts','admin_audit','pilot_admins','rollback_admin_security')
       and grantee in ('anon','authenticated')));
  raise exception 'TESTRESULT %', jsonb_pretty(out);
end $$;
