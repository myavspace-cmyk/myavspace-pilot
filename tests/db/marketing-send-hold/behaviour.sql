\i tests/db/marketing-safeguards/helpers.sql
create or replace function pg_temp.claim(caps text[] default array['marketing_design_v1']) returns jsonb language sql as $$ select public.email_claim(50, caps) $$;
create or replace function pg_temp.st(k text) returns text language sql as $$ select status from public.email_outbox where idem_key = k $$;
create temp table c (n int, j jsonb);
insert into public.pilot_settings values ('mailing_address', '1 Stage Way, Miami FL 33101') on conflict (key) do update set value = excluded.value;
update public.pilot_settings set value = '1' where key = 'comm_approval_threshold';
-- ---------- with the address set, everything flows ----------
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('h1_mk', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
insert into c select 1, pg_temp.claim();
select pg_temp.ok('H1 address set: Marketing email sent with the address in its footer settings',
  pg_temp.st('h1_mk') = 'sending' and (select j -> 0 -> 'settings' ->> 'mailing_address' from c where n = 1) = '1 Stage Way, Miami FL 33101');
-- ---------- approved campaign, address removed afterwards, scheduled send runs ----------
create temp table ids (k text primary key, id uuid);
insert into ids select k, public.admin_comm_save(null, (pg_temp.msg(cat, 'email', 'Hello {{first_name}}')::jsonb) || jsonb_build_object('scheduled_at', (now() + interval '1 hour')::text))
  from (values ('camp', 'marketing'), ('svc', 'service')) v(k, cat);
update public.comm_messages set test_sent_at = now() where id in (select id from ids);
select pg_temp.ok('H2a campaign submitted while the address was set goes to a second admin', public.admin_comm_submit((select id from ids where k = 'camp'), 3) = 'pending_approval');
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok('H2b and is approved for its scheduled time', public.admin_comm_review((select id from ids where k = 'camp'), true, null) = 'scheduled');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select public.admin_comm_submit((select id from ids where k = 'svc'), 3);
set test.uid = '00000000-0000-0000-0000-00000000000b';
select public.admin_comm_review((select id from ids where k = 'svc'), true, null);
set test.uid = '00000000-0000-0000-0000-00000000000a';
update public.pilot_settings set value = '' where key = 'mailing_address';
-- The scheduler's send time arrives: run the send for both (as run_due_comms would), plus other queued email.
select public.comm_send(id) from ids order by k;
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values
  ('sales', 'sales_outreach', '00000000-0000-0000-0000-000000000001', 'member1@example.test'),
  ('shift', 'shift_offer', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
insert into public.email_outbox (idem_key, type_key, user_id, to_email, vars) values
  ('selftest', 'announcement', '00000000-0000-0000-0000-00000000000a', 'admin-a@example.test', '{"is_test": true}');
create temp table camp_rows as select o.idem_key from public.email_outbox o join public.comm_deliveries d on d.id = o.comm_delivery_id where d.message_id = (select id from ids where k = 'camp');
create temp table svc_rows as select o.idem_key from public.email_outbox o join public.comm_deliveries d on d.id = o.comm_delivery_id where d.message_id = (select id from ids where k = 'svc');
insert into c select 2, pg_temp.claim();
select pg_temp.ok('H2 approved campaign whose address was removed before sending is held, not sent',
  (select count(*) from camp_rows) = 3 and (select bool_and(pg_temp.st(idem_key) = 'queued') from camp_rows)
  and (select bool_and(o.skip_reason = public.email_hold_reason() and o.next_attempt_at = 'infinity') from public.email_outbox o where o.idem_key in (select idem_key from camp_rows))
  and not exists (select 1 from c, jsonb_array_elements(c.j) e where c.n = 2 and (e ->> 'key' in (select idem_key from camp_rows) or e ->> 'key' = 'sales')));
select pg_temp.ok('H3 every Marketing type is held (sales outreach too)', pg_temp.st('sales') = 'queued' and (select skip_reason from public.email_outbox where idem_key = 'sales') = public.email_hold_reason());
select pg_temp.ok('H4 service messages and transaction emails still go out without the address',
  (select bool_and(pg_temp.st(idem_key) = 'sending') from svc_rows) and pg_temp.st('shift') = 'sending');
select pg_temp.ok('H5 a test to yourself is not held', pg_temp.st('selftest') = 'sending');
select pg_temp.ok('H6 admins get one alert with the count', (select count(*) from public.security_alerts where kind = 'marketing_email_held') = 1
  and (select detail from public.security_alerts where kind = 'marketing_email_held') like '4 Marketing email(s) held because the mailing address is missing.%');
insert into c select 3, pg_temp.claim();
select pg_temp.ok('H6b nothing new held: no repeat alert, nothing handed out', (select count(*) from public.security_alerts where kind = 'marketing_email_held') = 1
  and (select jsonb_array_length(j) from c where n = 3) = 0);
update public.email_outbox set expires_at = now() - interval '1 day' where idem_key in (select idem_key from camp_rows);
select public.email_claim(10, null);
select pg_temp.ok('H7 held emails do not expire while they wait', (select bool_and(pg_temp.st(idem_key) = 'queued') from camp_rows));
select pg_temp.ok('H8 the worker is not woken for held emails',
  not exists (select 1 from public.email_outbox where status = 'queued' and next_attempt_at <= now()));
update public.pilot_settings set value = '   ' where key = 'mailing_address';
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('blank', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
select pg_temp.claim();
select pg_temp.ok('H9 a blank (spaces only) address counts as missing', (select skip_reason from public.email_outbox where idem_key = 'blank') = public.email_hold_reason());
-- A failed Marketing email that gets retried while the address is missing is held too (same path as a worker retry).
select public.email_mark((select id from public.email_outbox where idem_key = 'h1_mk'), false, null, 'timeout', false);
update public.email_outbox set next_attempt_at = now() where idem_key = 'h1_mk';
select pg_temp.claim();
select pg_temp.ok('H10 a retry of a Marketing email is held while the address is missing', (select skip_reason from public.email_outbox where idem_key = 'h1_mk') = public.email_hold_reason());
select pg_temp.ok('H11 overview shows the held count and the missing address',
  (select (o ->> 'held_marketing')::int = 6 and (o ->> 'mailing_address_set')::boolean = false from public.admin_email_overview() o));
-- ---------- resuming ----------
select pg_temp.err('H12 resume refused while the address is missing', 'select public.admin_email_resume_held(6)', 'Add the mailing address');
update public.pilot_settings set value = '1 Stage Way, Miami FL 33101' where key = 'mailing_address';
set test.admin = 'no';
select pg_temp.err('H13 resume needs Communications permission (fresh sign-in)', 'select public.admin_email_resume_held(6)', 'Not allowed');
set test.admin = 'yes';
select pg_temp.err('H14 resume needs the held count typed', 'select public.admin_email_resume_held(5)', 'Type the number of held emails (6)');
select pg_temp.ok('H15 nothing is sent just because the address came back', jsonb_array_length(pg_temp.claim()) = 0 and pg_temp.st('blank') = 'queued');
-- Member 1 unsubscribes from news while the emails are held.
select set_config('test.optout', '00000000-0000-0000-0000-000000000001', false);
create temp table keys_before as select id, idem_key from public.email_outbox;
create temp table r16 as select public.admin_email_resume_held(6) n;
select pg_temp.ok('H16 resume works with the address back and is audited', (select n from r16) = 6
  and (select action || ':' || (after ->> 'resumed') from public.test_audit order by ctid desc limit 1) = 'resume held marketing emails:6');
insert into c select 4, pg_temp.claim();
select pg_temp.ok('H17 resumed emails go out once, to members still opted in, with the address',
  (select count(*) from c, jsonb_array_elements(c.j) e where c.n = 4) = 2
  and (select bool_and(e -> 'settings' ->> 'mailing_address' = '1 Stage Way, Miami FL 33101') from c, jsonb_array_elements(c.j) e where c.n = 4)
  and (select count(*) from public.email_outbox where user_id = '00000000-0000-0000-0000-000000000001' and status = 'skipped' and skip_reason = 'Member turned this email off') = 4);
select pg_temp.ok('H18 idempotency: same rows and keys, nothing duplicated or re-handed out',
  (select count(*) from public.email_outbox) = (select count(*) from keys_before)
  and not exists (select 1 from public.email_outbox o join keys_before k on k.id = o.id where k.idem_key <> o.idem_key)
  and jsonb_array_length(pg_temp.claim()) = 0);
select pg_temp.err('H19 a second resume finds nothing to do', 'select public.admin_email_resume_held(0)', 'No held Marketing emails');
-- ---------- choosing not to send ----------
select set_config('test.optout', '', false);
update public.pilot_settings set value = '' where key = 'mailing_address';
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('drop1', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
select pg_temp.claim();
create temp table r20 as select public.admin_email_discard_held(1) n;
select pg_temp.ok('H20 not sending: held emails are skipped with a clear reason', (select n from r20) = 1
  and (select status || '/' || skip_reason from public.email_outbox where idem_key = 'drop1') = 'skipped/Not sent: held for a missing mailing address, then cancelled by an admin');
update public.pilot_settings set value = '1 Stage Way' where key = 'mailing_address';
select pg_temp.ok('H21 and they stay unsent after the address returns', jsonb_array_length(pg_temp.claim()) = 0 and pg_temp.st('drop1') = 'skipped');
-- ---------- address removed after an email was already claimed ----------
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('inflight', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
insert into c select 5, pg_temp.claim();
update public.pilot_settings set value = '' where key = 'mailing_address';
select pg_temp.ok('H22 an email claimed before the address was removed carries the address it was claimed with',
  (select j -> 0 -> 'settings' ->> 'mailing_address' from c where n = 5) = '1 Stage Way' and pg_temp.st('inflight') = 'sending');
-- ---------- design capability (P1) still applies on top ----------
update public.pilot_settings set value = '1 Stage Way' where key = 'mailing_address';
-- ---------- grants and flags ----------
select pg_temp.ok('H23 resume / not-send are for signed-in admins only (checked inside), not the public',
  has_function_privilege('authenticated', 'public.admin_email_resume_held(integer)', 'execute') and not has_function_privilege('anon', 'public.admin_email_resume_held(integer)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_email_discard_held(integer)', 'execute') and not has_function_privilege('anon', 'public.admin_email_discard_held(integer)', 'execute'));
select pg_temp.ok('H24 the claim stays service-role only; the hold marker is internal',
  has_function_privilege('service_role', 'public.email_claim(integer,text[])', 'execute') and not has_function_privilege('authenticated', 'public.email_claim(integer,text[])', 'execute')
  and not has_function_privilege('anon', 'public.email_claim(integer,text[])', 'execute') and not has_function_privilege('authenticated', 'public.email_hold_reason()', 'execute'));
select pg_temp.ok('H25 security definer and empty search_path kept',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('email_claim','admin_email_overview','admin_email_resume_held','admin_email_discard_held')));
-- Leave one email held for the rollback check.
update public.pilot_settings set value = '' where key = 'mailing_address';
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('rb_held', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
select pg_temp.claim();
