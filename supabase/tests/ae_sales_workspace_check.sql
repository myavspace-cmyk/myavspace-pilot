-- Account Executive sales workspace checks. DISPOSABLE LOCAL SUPABASE ONLY; never run against the pilot or production.
-- Requires every repo migration, including 20261226070000_ae_sales_workspace and 20261226230000_ae_sales_fixes.
-- Uses the fictional @example.test fixture (account_executives_fixture.sql) inside one transaction that is always
-- rolled back. Run from the repository root against a freshly started local stack:
--   psql -X -v ON_ERROR_STOP=1 -v disposable=yes <loopback database URL> -f supabase/tests/ae_sales_workspace_check.sql
-- Output: one "SALES CHECK <name>: PASS|FAIL <got>" notice per check, then
-- "SALES RESULT: PASS|FAIL pass=.. fail=.. expected=..". Exit 0 only when every expected check ran and passed.
\set ON_ERROR_STOP 1
\if :{?disposable}
\else
  \echo 'REFUSED: pass -v disposable=yes, and only for a disposable local stack.'
  \quit 3
\endif
begin;
select set_config('ae_check.disposable', :'disposable', true);
do $guard$
begin
  if current_setting('ae_check.disposable', true) is distinct from 'yes' then raise exception 'REFUSED: -v disposable=yes is required'; end if;
  if exists (select 1 from auth.users au where au.email is null or au.email !~* '@example\.(test|com)$') then
    raise exception 'REFUSED: this database has accounts outside @example.test / @example.com; run only on a disposable stack';
  end if;
  if to_regprocedure('public.sales_directory()') is null then raise exception 'SETUP: the sales migration 20261226070000 is not applied'; end if;
  if not exists (select 1 from supabase_migrations.schema_migrations sm where sm.version = '20261226230000') then
    raise exception 'SETUP: the sales fixes migration 20261226230000 is not applied';
  end if;
  if exists (select 1 from public.sales_accounts) or exists (select 1 from public.sales_deals) or exists (select 1 from public.sales_quotes)
     or exists (select 1 from public.sales_outreach) then raise exception 'REFUSED: fresh sales workspace required'; end if;
end $guard$;
create temp table ae_check_guard (ok boolean) on commit drop;
\ir account_executives_fixture.sql

-- Act as a signed-in user (with an auth session id), or as an anonymous visitor when p_user is null.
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
create temp table sales_results (n serial, name text, pass boolean, got text) on commit drop;
grant insert, select on sales_results to anon, authenticated;
grant usage on sequence sales_results_n_seq to anon, authenticated;
create function pg_temp.chk(p_name text, p_pass boolean, p_got text) returns void language plpgsql as $$
begin insert into pg_temp.sales_results (name, pass, got) values (p_name, coalesce(p_pass, false), coalesce(p_got, '<null>')); end $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.try(text), pg_temp.chk(text, boolean, text) to anon, authenticated;

do $test$
declare
  v_super uuid; v_staff uuid; v_staff2 uuid; v_client uuid; v_client2 uuid;
  v_org uuid := gen_random_uuid(); v_org2 uuid := gen_random_uuid(); v_planner uuid := gen_random_uuid();
  v_sa uuid := gen_random_uuid(); v_ss uuid := gen_random_uuid(); v_s2 uuid := gen_random_uuid();
  v_sc uuid := gen_random_uuid(); v_sc2 uuid := gen_random_uuid();
  v_deal uuid; v_quote uuid; v_quote2 uuid; v_mail uuid; v_mail2 uuid;
  v_r text; v_j jsonb; v_fn text; v_tbl text;
  v_entry text[] := array['sales_directory()', 'sales_claim(uuid)', 'sales_deal_save(uuid,uuid,text,text,numeric,date,date,text)',
    'sales_quote_save(uuid,uuid,text,jsonb,date)', 'sales_quote_publish(uuid,uuid)', 'sales_quote_void(uuid,uuid)',
    'sales_contacts(uuid)', 'sales_outreach_save(uuid,uuid,uuid,text,text,uuid)', 'sales_outreach_send(uuid,uuid)',
    'sales_detail(uuid)', 'sales_client_quotes()', 'sales_quote_decide(uuid,boolean)', 'sales_admin_commissions()',
    'sales_admin_rate(integer)', 'sales_admin_adjust(uuid,integer,text)', 'sales_admin_transfer(uuid,uuid,text)'];
  v_private text[] := array['sales_can(uuid,text)', 'sales_recipient(uuid,uuid)', 'sales_log(uuid,text,jsonb)', 'sales_quote_total(jsonb)'];
  v_tables text[] := array['sales_rate', 'sales_accounts', 'sales_deals', 'sales_quotes', 'sales_outreach', 'sales_activity'];
begin
  -- 0. Fixture accounts and fictional companies. ae.user becomes a second internal staff member (staff2).
  select f.id into v_super from pg_temp.ae_fx f where f.k = 'super';
  select f.id into v_staff from pg_temp.ae_fx f where f.k = 'staff';
  select f.id into v_staff2 from pg_temp.ae_fx f where f.k = 'user';
  select f.id into v_client from pg_temp.ae_fx f where f.k = 'client1';
  select f.id into v_client2 from pg_temp.ae_fx f where f.k = 'client2';
  update public.account_controls ac set internal_staff = true where ac.user_id = v_staff2;
  insert into public.orgs (id, name, kind) values (v_org, 'Fictional Production', 'production'),
    (v_org2, 'Other Fictional Production', 'production'), (v_planner, 'Fictional Planner', 'planner');
  -- client1 (opted in) and client2 (no marketing consent) are both admins of the first production company.
  insert into public.memberships (org_id, user_id, role) values (v_org, v_client, 'admin'), (v_org, v_client2, 'admin');
  -- A membership can reset a new account to pending where the stack approval rule is manual; keep both approved.
  update public.account_controls ac set approval = 'approved' where ac.user_id in (v_client, v_client2);
  insert into public.comm_prefs (user_id, marketing_email) values (v_client, true)
    on conflict (user_id) do update set marketing_email = true, email_unsubscribed_at = null;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent, ip) values
    (v_sa, v_super, now(), now(), 'aal2', 'SalesCheck/1', '10.0.0.1'), (v_ss, v_staff, now(), now(), 'aal1', 'SalesCheck/2', '10.0.0.2'),
    (v_s2, v_staff2, now(), now(), 'aal1', 'SalesCheck/3', '10.0.0.3'), (v_sc, v_client, now(), now(), 'aal1', 'SalesCheck/4', '10.0.0.4'),
    (v_sc2, v_client2, now(), now(), 'aal1', 'SalesCheck/5', '10.0.0.5');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
    select gen_random_uuid(), x, now(), now(), 'password' from unnest(array[v_sa, v_ss, v_s2, v_sc, v_sc2]) x;

  -- 1. Shipped configuration (owner reads).
  perform pg_temp.chk('01_commission_rate_starts_at_0', (select sr.bps from public.sales_rate sr where sr.singleton) = 0,
    (select sr.bps::text from public.sales_rate sr where sr.singleton));
  perform pg_temp.chk('02_outreach_email_disabled_by_default', (select et.enabled from public.email_types et where et.key = 'sales_outreach') = false,
    (select et.enabled::text from public.email_types et where et.key = 'sales_outreach'));
  v_r := (select string_agg(e, ',') from unnest(v_entry) e where not has_function_privilege('authenticated', 'public.' || e, 'execute'));
  perform pg_temp.chk('03_signed_in_users_can_call_every_entry_point_including_void', v_r is null, coalesce(v_r, 'all callable'));
  v_r := (select string_agg(e, ',') from unnest(v_private) e where has_function_privilege('authenticated', 'public.' || e, 'execute'));
  perform pg_temp.chk('04_internal_helpers_not_callable', v_r is null, coalesce(v_r, 'none callable'));

  -- 2. Permissions are granted only through ae_set_staff by a freshly signed-in Super Admin.
  perform pg_temp.act(v_super, v_sa);
  v_r := public.admin_session_start();
  if v_r <> 'ok' then raise exception 'SETUP: Super Admin session did not start (%)', v_r; end if;
  v_r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''pipeline'',''outreach'',''quotes'',''commissions''])', v_staff));
  perform pg_temp.chk('05_super_grants_sales_permissions_via_ae_set_staff', v_r = 'ok', v_r);
  v_r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''pipeline''])', v_staff2));
  perform pg_temp.chk('06_super_grants_pipeline_only_to_staff2', v_r = 'ok', v_r);
  v_r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''billing''])', v_staff2));
  perform pg_temp.chk('07_unknown_permission_refused', v_r like 'denied%', v_r);
  v_r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''pipeline''])', v_staff2));
  perform pg_temp.chk('08_sales_permission_without_view_refused', v_r like 'denied%', v_r);
  execute 'reset role';
  perform pg_temp.chk('09_stored_permissions_match_grants',
    (select s.permissions from public.ae_staff s where s.user_id = v_staff) = array['view_accounts','pipeline','outreach','quotes','commissions']
    and (select s.permissions from public.ae_staff s where s.user_id = v_staff2) = array['view_accounts','pipeline'],
    (select string_agg(array_to_string(s.permissions, '+'), ' | ') from public.ae_staff s where s.user_id in (v_staff, v_staff2)));
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.ae_set_staff(%L, true, array[''view_accounts'',''pipeline'',''quotes''])', v_staff2));
  perform pg_temp.chk('10_staff_cannot_grant_permissions', v_r like 'denied%', v_r);

  -- 3. Anonymous visitors can call none of the sales functions.
  perform pg_temp.act(null, null);
  foreach v_fn in array v_entry || v_private loop
    perform pg_temp.chk('11_anon_denied: ' || split_part(v_fn, '(', 1), not has_function_privilege('anon', 'public.' || v_fn, 'execute'),
      case when has_function_privilege('anon', 'public.' || v_fn, 'execute') then 'callable' else 'not callable' end);
  end loop;
  v_r := pg_temp.try('select public.sales_client_quotes()') || ' | ' || pg_temp.try('select public.sales_directory()');
  perform pg_temp.chk('12_anon_calls_refused', v_r !~ '(^|\| )ok( \||$)', v_r);

  -- 4. No direct table access for signed-in users, including an AE with every sales permission.
  perform pg_temp.act(v_staff, v_ss);
  v_r := '';
  foreach v_tbl in array v_tables loop v_r := v_r || v_tbl || '=' || pg_temp.try(format('select count(*) from public.%I', v_tbl)) || ' '; end loop;
  perform pg_temp.chk('13_direct_reads_refused', v_r !~ '=ok ', v_r);
  v_r := pg_temp.try(format('insert into public.sales_accounts (org_id, owner_id) values (%L, %L)', v_org, v_staff))
    || ' | ' || pg_temp.try('update public.sales_rate set bps = 10000')
    || ' | ' || pg_temp.try('delete from public.sales_activity');
  perform pg_temp.chk('14_direct_writes_refused', v_r !~ '(^|\| )ok( \||$)', v_r);

  -- 5. Unauthorized callers: a non-staff company admin, and an AE without the permission.
  perform pg_temp.act(v_client, v_sc);
  v_r := pg_temp.try('select public.sales_directory()') || ' | ' || pg_temp.try(format('select public.sales_claim(%L)', v_org))
    || ' | ' || pg_temp.try('select public.sales_admin_commissions()') || ' | ' || pg_temp.try('select public.sales_admin_rate(1000)');
  perform pg_temp.chk('15_non_staff_refused', v_r !~ '(^|\| )ok( \||$)', v_r);
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try('select public.sales_admin_rate(1000)') || ' | ' || pg_temp.try('select public.sales_admin_commissions()');
  perform pg_temp.chk('16_ae_cannot_change_rate_or_read_all_commissions', v_r !~ '(^|\| )ok( \||$)', v_r);

  -- 6. Claims: production companies only, and each company once.
  v_r := pg_temp.try(format('select public.sales_claim(%L)', v_org));
  perform pg_temp.chk('17_ae_claims_production_company', v_r = 'ok', v_r);
  v_r := pg_temp.try(format('select public.sales_claim(%L)', v_planner));
  perform pg_temp.chk('18_non_production_company_refused', v_r like 'denied%', v_r);
  perform pg_temp.act(v_staff2, v_s2);
  v_r := pg_temp.try(format('select public.sales_claim(%L)', v_org));
  perform pg_temp.chk('19_duplicate_claim_refused', v_r like 'denied%', v_r);
  v_r := pg_temp.try(format('select public.sales_claim(%L)', v_org2));
  perform pg_temp.chk('20_second_ae_claims_another_company', v_r = 'ok', v_r);
  -- staff2 has pipeline only: no quotes, outreach or commissions, and no access to the first company.
  v_r := pg_temp.try(format('select public.sales_quote_save(%L, null, ''Q'', ''[{"description":"x","quantity":"1","unit_price":"1"}]'', current_date + 7)', v_org2))
    || ' | ' || pg_temp.try(format('select public.sales_contacts(%L)', v_org2));
  perform pg_temp.chk('21_missing_quotes_and_outreach_permissions_refused', v_r !~ '(^|\| )ok( \||$)', v_r);
  v_r := pg_temp.try(format('select public.sales_detail(%L)', v_org)) || ' | '
    || pg_temp.try(format('select public.sales_deal_save(%L, null, ''X'', ''prospect'', 10, null, null, '''')', v_org));
  perform pg_temp.chk('22_non_owner_ae_refused', v_r !~ '(^|\| )ok( \||$)', v_r);
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_detail(%L)', v_org2)) || ' | '
    || pg_temp.try(format('select public.sales_quote_save(%L, null, ''Q'', ''[{"description":"x","quantity":"1","unit_price":"1"}]'', current_date + 7)', v_org2))
    || ' | ' || pg_temp.try(format('select public.sales_outreach_save(%L, null, %L, ''Hi'', ''Body'', null)', v_org2, v_client));
  perform pg_temp.chk('23_owner_of_one_company_refused_on_another', v_r !~ '(^|\| )ok( \||$)', v_r);

  -- 7. Deals: closed won records the owner at the 0% rate.
  v_deal := public.sales_deal_save(v_org, null, 'Fictional deal', 'won', 1000, null, null, '');
  execute 'reset role';
  perform pg_temp.chk('24_won_deal_records_owner_at_0_percent',
    (select d.won_owner = v_staff and d.rate_bps = 0 from public.sales_deals d where d.id = v_deal),
    (select row(d.won_owner = v_staff, d.rate_bps)::text from public.sales_deals d where d.id = v_deal));
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_deal_save(%L, %L, ''Edit'', ''lost'', 1000, null, null, '''')', v_org, v_deal));
  perform pg_temp.chk('25_closed_won_deal_cannot_be_edited', v_r like 'denied%', v_r);

  -- 8. Quotes and void.
  v_quote := public.sales_quote_save(v_org, null, 'Fictional quote', '[{"description":"Service","quantity":"2","unit_price":"50"}]', current_date + 7);
  perform public.sales_quote_publish(v_org, v_quote);
  v_r := pg_temp.try(format('select public.sales_quote_void(%L, %L)', v_org, v_quote));
  perform pg_temp.chk('26_owner_voids_open_quote', v_r = 'ok', v_r);
  execute 'reset role';
  perform pg_temp.chk('27_voided_quote_status', (select q.status from public.sales_quotes q where q.id = v_quote) = 'void',
    (select q.status from public.sales_quotes q where q.id = v_quote));
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_quote_void(%L, %L)', v_org, v_quote));
  perform pg_temp.chk('28_void_twice_refused', v_r like 'denied%', v_r);
  perform pg_temp.act(v_client, v_sc);
  v_r := pg_temp.try(format('select public.sales_quote_decide(%L, true)', v_quote));
  perform pg_temp.chk('29_client_cannot_accept_void_quote', v_r like 'denied%', v_r);
  perform pg_temp.act(v_staff2, v_s2);
  v_r := pg_temp.try(format('select public.sales_quote_void(%L, %L)', v_org, v_quote));
  perform pg_temp.chk('30_non_owner_cannot_void', v_r like 'denied%', v_r);

  -- 9. Outreach and consent.
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_outreach_save(%L, null, %L, ''Hi'', ''Body'', null)', v_org, v_client2));
  perform pg_temp.chk('31_recipient_without_consent_refused', v_r like 'denied%', v_r);
  v_r := pg_temp.try(format('select public.sales_outreach_save(%L, null, %L, ''Hi'', ''Body'', null)', v_org, v_staff2));
  perform pg_temp.chk('32_non_member_recipient_refused', v_r like 'denied%', v_r);
  v_quote2 := public.sales_quote_save(v_org, null, 'Second quote', '[{"description":"Service","quantity":"1","unit_price":"100"}]', current_date + 7);
  v_mail := public.sales_outreach_save(v_org, null, v_client, 'Quote available', 'Please review.', v_quote2);
  execute 'reset role';
  update public.comm_prefs cp set email_unsubscribed_at = now() where cp.user_id = v_client;
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_outreach_send(%L, %L)', v_org, v_mail));
  perform pg_temp.chk('33_send_refused_after_opt_out', v_r like 'denied%', v_r);
  execute 'reset role';
  update public.comm_prefs cp set email_unsubscribed_at = null where cp.user_id = v_client;
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_outreach_send(%L, %L)', v_org, v_mail));
  perform pg_temp.chk('34_send_to_opted_in_admin_accepted', v_r = 'ok', v_r);
  execute 'reset role';
  perform pg_temp.chk('35_disabled_email_type_means_no_delivery',
    (select eo.status = 'skipped' and eo.skip_reason = 'This email type is turned off' from public.email_outbox eo where eo.idem_key = 'sales:' || v_mail::text),
    (select row(eo.status, eo.skip_reason)::text from public.email_outbox eo where eo.idem_key = 'sales:' || v_mail::text));
  perform pg_temp.chk('36_no_queued_sales_email', not exists (select 1 from public.email_outbox eo where eo.type_key = 'sales_outreach' and eo.status = 'queued'),
    (select count(*)::text from public.email_outbox eo where eo.type_key = 'sales_outreach' and eo.status = 'queued'));

  -- 10. The recipient decides once.
  perform pg_temp.act(v_client, v_sc);
  v_j := public.sales_client_quotes();
  perform pg_temp.chk('37_opted_in_admin_sees_open_quote', v_j @> jsonb_build_array(jsonb_build_object('id', v_quote2, 'status', 'open')), left(v_j::text, 80));
  v_r := pg_temp.try(format('select public.sales_quote_decide(%L, true)', v_quote2));
  perform pg_temp.chk('38_client_accepts_quote', v_r = 'ok', v_r);
  v_r := pg_temp.try(format('select public.sales_quote_decide(%L, false)', v_quote2));
  perform pg_temp.chk('39_quote_decided_once', v_r like 'denied%', v_r);

  -- 11. Transfer keeps won_owner; the old owner loses access.
  perform pg_temp.act(v_super, v_sa);
  v_r := pg_temp.try(format('select public.sales_admin_transfer(%L, %L, '''')', v_org, v_staff2));
  perform pg_temp.chk('40_transfer_without_reason_refused', v_r like 'denied%', v_r);
  v_r := pg_temp.try(format('select public.sales_admin_transfer(%L, %L, ''Fictional handover'')', v_org, v_client));
  perform pg_temp.chk('41_transfer_to_non_ae_refused', v_r like 'denied%', v_r);
  v_r := pg_temp.try(format('select public.sales_admin_transfer(%L, %L, ''Fictional handover'')', v_org, v_staff2));
  perform pg_temp.chk('42_super_transfers_account', v_r = 'ok', v_r);
  execute 'reset role';
  perform pg_temp.chk('43_transfer_preserves_won_owner',
    (select d.won_owner = v_staff and d.rate_bps = 0 from public.sales_deals d where d.id = v_deal)
    and (select a.owner_id from public.sales_accounts a where a.org_id = v_org) = v_staff2,
    (select row(d.won_owner = v_staff, d.rate_bps)::text from public.sales_deals d where d.id = v_deal));
  perform pg_temp.act(v_staff, v_ss);
  v_r := pg_temp.try(format('select public.sales_detail(%L)', v_org));
  perform pg_temp.chk('44_previous_owner_loses_access', v_r like 'denied%', v_r);
  perform pg_temp.act(v_staff2, v_s2);
  v_r := pg_temp.try(format('select public.sales_detail(%L)', v_org));
  perform pg_temp.chk('45_new_owner_sees_account', v_r = 'ok', v_r);

  -- 12. Commissions stay at 0%, and every successful action left exactly one activity record (2 claims, deal, 2 quote
  --     saves, publish, void, outreach draft, queued, accept, transfer = 11; refused attempts roll back their rows).
  execute 'reset role';
  perform pg_temp.chk('46_rate_still_0_percent', (select sr.bps from public.sales_rate sr where sr.singleton) = 0,
    (select sr.bps::text from public.sales_rate sr where sr.singleton));
  perform pg_temp.chk('47_each_successful_action_logged_once', (select count(*) from public.sales_activity sa where sa.org_id in (v_org, v_org2)) = 11,
    (select count(*)::text from public.sales_activity sa where sa.org_id in (v_org, v_org2)));
end $test$;

-- Report. A run that stopped early fails on the expected count.
do $report$
declare v_pass int; v_fail int; v_total int; v_expected int := 66; x record;
begin
  for x in select sr.n, sr.name, sr.pass, sr.got from pg_temp.sales_results sr order by sr.n loop
    raise notice 'SALES CHECK %: % %', x.name, case when x.pass then 'PASS' else 'FAIL' end, x.got;
  end loop;
  select count(*) filter (where sr.pass), count(*) filter (where not sr.pass), count(*) into v_pass, v_fail, v_total from pg_temp.sales_results sr;
  if v_fail = 0 and v_total = v_expected then raise notice 'SALES RESULT: PASS pass=% fail=% expected=%', v_pass, v_fail, v_expected;
  else raise exception 'SALES RESULT: FAIL pass=% fail=% total=% expected=%', v_pass, v_fail, v_total, v_expected; end if;
end $report$;
rollback;
