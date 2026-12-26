-- Account Executive integration checks. DISPOSABLE LOCAL SUPABASE ONLY; never run against the pilot or production.
-- Requires every repo migration, including the AE migration (20261225001000). Creates its own fictional accounts
-- (supabase/tests/account_executives_fixture.sql, all @example.test) inside one transaction that is always rolled back.
-- Run from the repository root, against the loopback database of a freshly started local stack:
--   psql -X -v ON_ERROR_STOP=1 -v disposable=yes "postgresql://postgres@127.0.0.1:54322/postgres" -f supabase/tests/account_executives_check.sql
-- Refuses to run without -v disposable=yes, or if the database holds any account outside @example.test / @example.com.
-- Output: one "CHECK <name>: PASS|FAIL <got>" notice per check, then "RESULT: PASS|FAIL pass=.. fail=.. expected=..".
-- Exit 0 only when every expected check ran and passed.
\set ON_ERROR_STOP 1
\if :{?disposable}
\else
  \echo 'REFUSED: pass -v disposable=yes, and only for a disposable local stack.'
  \quit 3
\endif
begin;
select set_config('ae_check.disposable', :'disposable', true);
-- Safety guard: refuse anything that looks like a real database (real people's accounts, or no explicit flag).
do $guard$
begin
  if current_setting('ae_check.disposable', true) is distinct from 'yes' then raise exception 'REFUSED: -v disposable=yes is required'; end if;
  if exists (select 1 from auth.users where email is null or email !~* '@example\.(test|com)$') then
    raise exception 'REFUSED: this database has accounts outside @example.test / @example.com; run only on a disposable stack';
  end if;
  if to_regprocedure('public.ae_set_staff(uuid,boolean,text[])') is null then raise exception 'SETUP: the AE migration 20261225001000 is not applied'; end if;
end $guard$;
create temp table ae_check_guard (ok boolean) on commit drop;
\ir account_executives_fixture.sql

-- Act as a signed-in user (with an auth session id) or as an anonymous visitor.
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
-- Run a statement as the current role: 'ok' or 'denied: <message>'. Each attempt is its own subtransaction.
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return 'denied: ' || left(sqlerrm, 80); end $$;
-- Rows the current role can see in a table, or 'denied'.
create function pg_temp.vis(p_table text) returns text language plpgsql as $$
declare n bigint;
begin execute format('select count(*) from public.%I', p_table) into n; return n::text;
exception when others then return 'denied'; end $$;
create temp table ae_results (n serial, name text, pass boolean, got text) on commit drop;
grant insert, select on ae_results to anon, authenticated;
grant usage on sequence ae_results_n_seq to anon, authenticated;
create function pg_temp.chk(p_name text, p_pass boolean, p_got text) returns void language plpgsql as $$
begin insert into pg_temp.ae_results(name, pass, got) values (p_name, coalesce(p_pass, false), coalesce(p_got, '<null>')); end $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.try(text), pg_temp.vis(text), pg_temp.chk(text, boolean, text) to anon, authenticated;

do $$
declare
  jamie uuid; sam uuid; riley uuid; c1 uuid; c2 uuid;
  js uuid := gen_random_uuid(); ss uuid := gen_random_uuid(); rs uuid := gen_random_uuid();
  r text; j jsonb; before_vis jsonb := '{}'; after_vis jsonb := '{}'; t text; fn text; audit_before bigint;
  fin_tables text[] := array['invoices','crew_invoices','crew_invoice_items','labor_invoices','labor_bill_rates','offer_pay',
    'worked_hours','payroll_access_grants','payroll_access_log','plans','fee_rules','promo_codes','promo_redemptions','ad_invoices',
    'billing_outbox','admin_members','admin_sessions','admin_audit','account_controls'];
  denied_calls text[];
begin
  -- 0. Fixture accounts (fictional, created by account_executives_fixture.sql in this transaction).
  --    jamie = Super Admin (ae.super), sam = staff member (ae.staff), riley = ordinary member (ae.user), c1/c2 = clients.
  select id into jamie from pg_temp.ae_fx where k = 'super';
  select id into sam from pg_temp.ae_fx where k = 'staff';
  select id into riley from pg_temp.ae_fx where k = 'user';
  select id into c1 from pg_temp.ae_fx where k = 'client1';
  select id into c2 from pg_temp.ae_fx where k = 'client2';
  if jamie is null or sam is null or riley is null or c1 is null or c2 is null then raise exception 'SETUP: fixture accounts missing'; end if;
  if exists (select 1 from public.ae_staff) or exists (select 1 from public.ae_assignments) then raise exception 'SETUP: AE tables must start empty'; end if;
  if exists (select 1 from public.admin_members where user_id = sam and status = 'active') then raise exception 'SETUP: the staff member must not be an admin'; end if;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent, ip) values
    (js, jamie, now(), now(), 'aal2', 'AeCheck/1', '10.0.0.1'), (ss, sam, now(), now(), 'aal1', 'AeCheck/2', '10.0.0.2'),
    (rs, riley, now(), now(), 'aal1', 'AeCheck/3', '10.0.0.3');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method) values
    (gen_random_uuid(), js, now(), now(), 'password'), (gen_random_uuid(), ss, now(), now(), 'password'), (gen_random_uuid(), rs, now(), now(), 'password');
  audit_before := (select count(*) from public.admin_audit where action like 'ae.%');

  -- 1. Before any grant: eligible staff has no access, and sees no more billing or payroll data than before.
  perform pg_temp.act(sam, ss);
  foreach t in array fin_tables loop before_vis := before_vis || jsonb_build_object(t, pg_temp.vis(t)); end loop;
  perform pg_temp.chk('01_no_access_before_grant', public.ae_access() = false, public.ae_access()::text);
  r := pg_temp.try('select public.ae_my_accounts()');
  perform pg_temp.chk('02_no_accounts_before_grant', r like 'denied%', r);

  -- 2. Super Admin grants (fresh admin session).
  perform pg_temp.act(jamie, js);
  r := public.admin_session_start();
  if r <> 'ok' then raise exception 'SETUP: Super Admin session did not start (%)', r; end if;
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''notes''])', sam));
  perform pg_temp.chk('03_super_grants_view_and_notes', r = 'ok', r);
  r := pg_temp.try(format('select public.ae_assign(%L, %L, true)', sam, c1));
  perform pg_temp.chk('04_super_assigns_client', r = 'ok', r);
  -- Super Admins can grant themselves access only when independently eligible as internal staff.
  t := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts''])', jamie));
  execute 'reset role';
  update public.account_controls set internal_staff = true where user_id = jamie;
  perform pg_temp.act(jamie, js);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts''])', jamie));
  perform pg_temp.chk('05_super_self_grant_requires_eligibility', t like 'denied%' and r = 'ok' and public.ae_access(), t || ' | ' || r);
  execute 'reset role';
  delete from public.ae_staff where user_id = jamie;
  update public.account_controls set internal_staff = false where user_id = jamie;
  perform pg_temp.act(jamie, js);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts''])', riley));
  perform pg_temp.chk('06_cannot_grant_non_staff', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''notes''])', sam));
  perform pg_temp.chk('07_edit_without_view_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''billing''])', sam));
  perform pg_temp.chk('08_unknown_permission_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_assign(%L, %L, true)', sam, jamie));
  perform pg_temp.chk('09_internal_account_not_assignable', r like 'denied%', r);
  j := public.ae_admin_directory();
  perform pg_temp.chk('10_directory_lists_staff_and_client',
    exists (select 1 from jsonb_array_elements(j->'staff') s where s->>'id' = sam::text and s->'clients' ? c1::text)
    and exists (select 1 from jsonb_array_elements(j->'clients') c where c->>'id' = c2::text), left(j::text, 80));
  -- Stale sign-in: grants need a sign-in confirmed in the last 10 minutes.
  execute 'reset role';
  update auth.mfa_amr_claims set created_at = now() - interval '11 minutes', updated_at = now() - interval '11 minutes' where session_id = js;
  perform pg_temp.act(jamie, js);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts''])', sam));
  perform pg_temp.chk('11_stale_signin_cannot_grant', r like 'denied%REAUTH%', r);
  r := pg_temp.try(format('select public.ae_assign(%L, %L, true)', sam, c2));
  perform pg_temp.chk('12_stale_signin_cannot_assign', r like 'denied%REAUTH%', r);
  execute 'reset role';
  update auth.mfa_amr_claims set updated_at = now() where session_id = js;

  -- 3. Non-Super-Admin callers cannot manage grants.
  perform pg_temp.act(riley, rs);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts''])', sam));
  perform pg_temp.chk('13_user_cannot_grant', r like 'denied%', r);
  r := pg_temp.try('select public.ae_admin_directory()');
  perform pg_temp.chk('14_user_cannot_read_directory', r like 'denied%', r);
  perform pg_temp.act(null, null);
  r := pg_temp.try('select public.ae_access()');
  perform pg_temp.chk('15_anon_cannot_call', r like 'denied%', r);

  -- 4. Staff: only the assigned client, only the granted fields.
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('16_staff_has_access', public.ae_access(), public.ae_access()::text);
  j := public.ae_my_accounts();
  perform pg_temp.chk('17_only_assigned_client_listed', jsonb_array_length(j->'accounts') = 1 and j->'accounts'->0->>'id' = c1::text, left(j::text, 80));
  perform pg_temp.chk('18_ungranted_fields_hidden', j->'accounts'->0->'follow_up' = 'null'::jsonb and j->'accounts'->0->'onboarding' = 'null'::jsonb, left(j::text, 80));
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Fictional note: prefers email'')', c1));
  perform pg_temp.chk('19_granted_notes_saved', r = 'ok', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''followups'', ''2027-01-15'')', c1));
  perform pg_temp.chk('20_ungranted_followups_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''onboarding'', ''in_progress'')', c1));
  perform pg_temp.chk('21_ungranted_onboarding_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Forbidden'')', c2));
  perform pg_temp.chk('22_unassigned_client_write_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Forbidden'')', jamie));
  perform pg_temp.chk('23_internal_account_write_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''billing'', ''x'')', c1));
  perform pg_temp.chk('24_unknown_field_refused', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', repeat(''x'', 4001))', c1));
  perform pg_temp.chk('25_note_length_limit', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''notes'',''followups''])', sam));
  perform pg_temp.chk('26_staff_cannot_grant_self', r like 'denied%', r);
  r := pg_temp.try(format('select public.ae_assign(%L, %L, true)', sam, c2));
  perform pg_temp.chk('27_staff_cannot_assign_self', r like 'denied%', r);
  -- No direct table access and no helper functions.
  r := pg_temp.try('select count(*) from public.ae_staff') || ' | ' || pg_temp.try('select count(*) from public.ae_assignments') || ' | ' || pg_temp.try('select count(*) from public.ae_activity');
  perform pg_temp.chk('28_direct_reads_refused', r !~ '(^|\| )ok( \||$)', r);
  r := pg_temp.try(format('update public.ae_assignments set notes = ''x'' where client_id = %L', c2))
    || ' | ' || pg_temp.try(format('insert into public.ae_assignments(staff_id, client_id) values (%L, %L)', sam, c2))
    || ' | ' || pg_temp.try(format('update public.ae_staff set permissions = array[''view_accounts'',''notes'',''followups'',''onboarding''] where user_id = %L', sam));
  perform pg_temp.chk('29_direct_writes_refused', r !~ '(^|\| )ok( \||$)', r);
  r := pg_temp.try(format('select public.ae_can(''notes'')')) || ' | ' || pg_temp.try(format('select public.ae_client(%L)', c2))
    || ' | ' || pg_temp.try(format('select public.ae_eligible(%L)', sam));
  perform pg_temp.chk('30_helper_functions_refused', r !~ '(^|\| )ok( \||$)', r);

  -- 5. No billing, payroll or general administration.
  denied_calls := array[
    'select public.admin_accounts()', 'select public.admin_billing_status()', 'select public.admin_plans()', 'select public.admin_fee_rules()',
    'select public.admin_promos()', 'select public.admin_memberships()', 'select public.admin_overview()', 'select public.admin_features()',
    'select public.admin_reports(current_date - 30, current_date)', 'select public.admin_security_center()', 'select public.admin_audit_list('''', 10)',
    format('select public.admin_set_plan(%L, ''none'', null, null, null, null)', c1),
    format('select public.admin_membership_history(%L)', c1),
    format('select public.admin_fee_preview(%L, ''labor'', 100, 1)', c1),
    format('select public.admin_set_member(%L, ''super_admin'', null)', sam),
    format('select public.admin_account_block(%L, true, ''x'')', c1)];
  foreach fn in array denied_calls loop
    r := pg_temp.try(fn);
    perform pg_temp.chk('31_denied: ' || left(fn, 60), r like 'denied%', r);
  end loop;
  r := public.admin_session_start();
  perform pg_temp.chk('32_no_admin_session', r <> 'ok', r);
  perform pg_temp.chk('33_admin_state_not_admin', public.admin_session_state() = 'not_admin', public.admin_session_state());

  -- 6. Full grant, then every revocation path keeps existing data.
  perform pg_temp.act(jamie, js);
  perform public.ae_set_staff(sam, true, array['view_accounts','notes','followups','onboarding']);
  perform pg_temp.act(sam, ss);
  r := pg_temp.try(format('select public.ae_update(%L, ''followups'', ''2027-01-15'')', c1)) || ' | '
    || pg_temp.try(format('select public.ae_update(%L, ''onboarding'', ''in_progress'')', c1));
  perform pg_temp.chk('34_full_grant_followup_and_onboarding_saved', r = 'ok | ok', r);
  j := public.ae_my_accounts();
  perform pg_temp.chk('35_full_grant_values_visible', j->'accounts'->0->>'notes' = 'Fictional note: prefers email'
    and j->'accounts'->0->>'follow_up' = '2027-01-15' and j->'accounts'->0->>'onboarding' = 'in_progress', left(j::text, 120));
  foreach t in array fin_tables loop after_vis := after_vis || jsonb_build_object(t, pg_temp.vis(t)); end loop;
  perform pg_temp.chk('36_no_extra_billing_or_payroll_visibility', after_vis = before_vis,
    (select coalesce(string_agg(k || ':' || (before_vis->>k) || '->' || (after_vis->>k), ', '), 'same') from jsonb_object_keys(after_vis) k where after_vis->>k is distinct from before_vis->>k));

  -- 6a. Remove one permission (notes): hidden and not editable, but kept.
  perform pg_temp.act(jamie, js);
  perform public.ae_set_staff(sam, true, array['view_accounts','followups','onboarding']);
  perform pg_temp.act(sam, ss);
  j := public.ae_my_accounts();
  perform pg_temp.chk('37_revoked_notes_hidden', j->'accounts'->0->'notes' = 'null'::jsonb and j->'accounts'->0->>'follow_up' = '2027-01-15', left(j::text, 120));
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Overwrite'')', c1));
  perform pg_temp.chk('38_revoked_notes_not_editable', r like 'denied%', r);
  execute 'reset role';
  perform pg_temp.chk('39_revoked_permission_keeps_notes', (select notes from public.ae_assignments where staff_id = sam and client_id = c1) = 'Fictional note: prefers email',
    (select notes from public.ae_assignments where staff_id = sam and client_id = c1));
  perform pg_temp.act(jamie, js);
  perform public.ae_set_staff(sam, true, array['view_accounts','notes','followups','onboarding']);
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('40_regrant_shows_same_notes', public.ae_my_accounts()->'accounts'->0->>'notes' = 'Fictional note: prefers email', public.ae_my_accounts()::text);

  -- 6b. Unassign the client: gone from the list, not editable, data kept; reassigning restores it.
  perform pg_temp.act(jamie, js);
  perform public.ae_assign(sam, c1, false);
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('41_unassigned_client_hidden', jsonb_array_length(public.ae_my_accounts()->'accounts') = 0, public.ae_my_accounts()::text);
  r := pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Overwrite'')', c1));
  perform pg_temp.chk('42_unassigned_client_not_editable', r like 'denied%', r);
  execute 'reset role';
  perform pg_temp.chk('43_unassign_keeps_notes_followup_onboarding',
    (select notes = 'Fictional note: prefers email' and follow_up = date '2027-01-15' and onboarding = 'in_progress' from public.ae_assignments where staff_id = sam and client_id = c1),
    (select row(notes, follow_up, onboarding)::text from public.ae_assignments where staff_id = sam and client_id = c1));
  perform pg_temp.act(jamie, js);
  perform public.ae_assign(sam, c1, true);
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('44_reassign_restores_notes', public.ae_my_accounts()->'accounts'->0->>'notes' = 'Fictional note: prefers email', public.ae_my_accounts()::text);

  -- 6c. Disable access entirely through the Super Admin page path.
  perform pg_temp.act(jamie, js);
  r := pg_temp.try(format('select public.ae_set_staff(%L, false, ''{}''::text[])', sam));
  perform pg_temp.chk('45_super_revokes_all', r = 'ok', r);
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('46_revoked_no_access', public.ae_access() = false, public.ae_access()::text);
  r := pg_temp.try('select public.ae_my_accounts()') || ' | ' || pg_temp.try(format('select public.ae_update(%L, ''notes'', ''Overwrite'')', c1));
  perform pg_temp.chk('47_revoked_reads_and_writes_refused', r !~ '(^|\| )ok( \||$)', r);
  execute 'reset role';
  perform pg_temp.chk('48_full_revocation_keeps_notes', (select notes from public.ae_assignments where staff_id = sam and client_id = c1) = 'Fictional note: prefers email',
    (select notes from public.ae_assignments where staff_id = sam and client_id = c1));

  -- 6d. Losing staff eligibility ends access immediately, even with grants still on.
  perform pg_temp.act(jamie, js);
  perform public.ae_set_staff(sam, true, array['view_accounts','notes']);
  execute 'reset role';
  update public.account_controls set internal_staff = false where user_id = sam;
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('49_ineligible_staff_no_access', public.ae_access() = false, public.ae_access()::text);
  execute 'reset role';
  update public.account_controls set internal_staff = true, blocked = true where user_id = sam;
  perform pg_temp.act(sam, ss);
  perform pg_temp.chk('50_blocked_staff_no_access', public.ae_access() = false, public.ae_access()::text);
  execute 'reset role';
  perform pg_temp.chk('51_eligibility_loss_keeps_notes', (select notes from public.ae_assignments where staff_id = sam and client_id = c1) = 'Fictional note: prefers email',
    (select notes from public.ae_assignments where staff_id = sam and client_id = c1));

  -- 7. Audit trail: grants and assignments by the Super Admin, staff edits logged, logs cannot be changed.
  perform pg_temp.chk('52_admin_audit_records_grants',
    (select count(*) from public.admin_audit where action in ('ae.staff','ae.assignment') and admin_id = jamie) - audit_before >= 9,
    ((select count(*) from public.admin_audit where action like 'ae.%') - audit_before)::text);
  perform pg_temp.chk('53_activity_records_staff_edits',
    (select count(*) from public.ae_activity where actor = sam and client_id = c1) = 3,
    (select string_agg(action, ',' order by id) from public.ae_activity where actor = sam));
  r := pg_temp.try('update public.ae_activity set action = ''x''') || ' | ' || pg_temp.try('delete from public.ae_activity');
  perform pg_temp.chk('54_activity_immutable_even_for_owner', r !~ '(^|\| )ok( \||$)', r);
  perform pg_temp.chk('55_no_api_role_table_grants', (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('ae_staff','ae_assignments','ae_activity') and grantee in ('anon','authenticated')) = 0, 'see grants');
end $$;

-- Report. A run that stopped early fails on the expected count.
do $$
declare p int; f int; total int; expected int := 70; x record;
begin
  for x in select * from pg_temp.ae_results order by n loop
    raise notice 'CHECK %: % %', x.name, case when x.pass then 'PASS' else 'FAIL' end, x.got;
  end loop;
  select count(*) filter (where pass), count(*) filter (where not pass), count(*) into p, f, total from pg_temp.ae_results;
  if f = 0 and total = expected then raise notice 'RESULT: PASS pass=% fail=% expected=%', p, f, expected;
  else raise exception 'RESULT: FAIL pass=% fail=% total=% expected=%', p, f, total, expected; end if;
end $$;
rollback;
