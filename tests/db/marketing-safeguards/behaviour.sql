\i tests/db/marketing-safeguards/helpers.sql
-- ---------- P2: design rules in the database ----------
select pg_temp.err('T1 designed marketing email saves', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('marketing','email', pg_temp.design())), null);
select pg_temp.err('T2 designed service message refused', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('service','email', pg_temp.design())), 'Marketing category and email channel only');
select pg_temp.err('T3 designed message with in-app refused', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('marketing','email,in_app', pg_temp.design())), 'Marketing category and email channel only');
select pg_temp.err('T4 design over 19,000 characters refused', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('marketing','email', pg_temp.design(19000))), 'invalid or too long');
select pg_temp.err('T5 plain service in-app message still saves', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('service','in_app', 'Hello {{first_name}}')), null);
select pg_temp.err('T5b plain marketing message on both channels still saves', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('marketing','in_app,email', 'Hi')), null);
select pg_temp.err('T6 designed template rules match', format('select public.admin_comm_template_save(null, (%L::jsonb) || ''{"name":"Tpl"}'')', pg_temp.msg('service','email', pg_temp.design())), 'Marketing category and email channel only');
select pg_temp.err('T6b designed marketing template saves', format('select public.admin_comm_template_save(null, (%L::jsonb) || ''{"name":"Tpl"}'')', pg_temp.msg('marketing','email', pg_temp.design())), null);
select pg_temp.err('T6c plain template still saves (default in-app channel)', $q$select public.admin_comm_template_save(null, '{"name":"Plain","subject":"Hello","category":"service","channels":["in_app"],"body":"x"}')$q$, null);
-- ---------- P3: postal address at submit and approval ----------
create temp table ids (k text primary key, id uuid);
insert into ids select k, public.admin_comm_save(null, pg_temp.msg(c, ch, b)::jsonb) from (values
  ('mk_email','marketing','email','Plain marketing'), ('mk_inapp','marketing','in_app','Plain in-app'), ('svc_email','service','email','Service'),
  ('design','marketing','email', pg_temp.design()), ('review','marketing','email','For review'), ('review_back','marketing','email','Sent back')) v(k, c, ch, b);
-- Legacy draft saved before this migration, bypassing the new save check: a design marked Service.
insert into public.comm_messages (name, subject, category, channels, body, created_by) values ('legacy', 'Legacy', 'service', array['email'], pg_temp.design(), auth.uid());
insert into ids select 'legacy', id from public.comm_messages where name = 'legacy';
update public.comm_messages set test_sent_at = now();
delete from public.pilot_settings where key = 'mailing_address';
select pg_temp.err('T7 marketing email submit refused without address', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'mk_email')), 'must include a postal address');
insert into public.pilot_settings values ('mailing_address', '   ');
select pg_temp.err('T7b blank address counts as missing', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'mk_email')), 'must include a postal address');
select pg_temp.err('T8 marketing in-app only submit unaffected', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'mk_inapp')), null);
select pg_temp.err('T9 service email submit unaffected', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'svc_email')), null);
select pg_temp.err('T10 legacy design marked Service refused at submit', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'legacy')), 'Marketing category and email channel only');
update public.pilot_settings set value = '1 Stage Way, Miami FL 33101' where key = 'mailing_address';
select pg_temp.err('T11 marketing email submit works with address', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'mk_email')), null);
select pg_temp.err('T11b designed email submit works with address', format('select public.admin_comm_submit(%L, 3)', (select id from ids where k = 'design')), null);
update public.pilot_settings set value = '1' where key = 'comm_approval_threshold';
select pg_temp.ok('T12 large send still goes to a second admin', public.admin_comm_submit((select id from ids where k = 'review'), 3) = 'pending_approval');
select public.admin_comm_submit((select id from ids where k = 'review_back'), 3);
update public.pilot_settings set value = '' where key = 'mailing_address';
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.err('T13 approval refused when address removed meanwhile', format('select public.admin_comm_review(%L, true, null)', (select id from ids where k = 'review')), 'must include a postal address');
select pg_temp.err('T14 sending back to draft still works without address', format('select public.admin_comm_review(%L, false, ''fix'')', (select id from ids where k = 'review_back')), null);
update public.pilot_settings set value = '1 Stage Way' where key = 'mailing_address';
set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.err('T15 same admin still cannot approve', format('select public.admin_comm_review(%L, true, null)', (select id from ids where k = 'review')), 'different administrator');
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok('T16 approval works with address', public.admin_comm_review((select id from ids where k = 'review'), true, null) = 'sent');
set test.admin = 'no';
select pg_temp.err('T17 permission still required', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('marketing','email', pg_temp.design())), 'Not allowed');
set test.admin = 'yes';
-- ---------- P1: worker capability at claim time ----------
\i tests/db/marketing-safeguards/queue.sql
create temp table first_claim as select jsonb_array_length(public.email_claim(p_limit => 1)) n;
select pg_temp.ok('T21 held designs never block other mail (oldest are designs, limit 1 still gets plain mail)',
  (select n from first_claim) = 1 and (select status from public.email_outbox where idem_key = 'plain') = 'sending'
  and (select count(*) from public.email_outbox where status = 'queued' and idem_key in ('design','design_test')) = 2);
select pg_temp.ok('T18 old worker call (p_limit only) still works', (select jsonb_typeof(public.email_claim(p_limit => 10))) = 'array');
select pg_temp.ok('T19 old worker got every non-design email', (select count(*) from public.email_outbox where status = 'sending' and idem_key in ('plain','shift','later')) = 3);
select pg_temp.ok('T20 old worker left the designed newsletter and its test queued', (select count(*) from public.email_outbox where status = 'queued' and idem_key in ('design','design_test')) = 2);
create temp table got as select j from jsonb_array_elements(public.email_claim(10, array['marketing_design_v1'])) j;
select pg_temp.ok('T22 capable worker gets all three designed emails, body untouched apart from the name',
  (select count(*) from got where j ->> 'body' like 'MAVS-MARKETING-DESIGN-V1' || chr(10) || '%') = 3
  and (select count(*) from got where j ->> 'to' = 'member1@example.test' and j ->> 'body' like '%' || chr(10) || 'Sam') = 2
  and (select bool_and(j ->> 'unsub_cat' = 'announcements' and length(j ->> 'unsub_token') = 64) from got));
select pg_temp.ok('T23 opted-out member skipped even for a capable worker',
  (select count(*) from got where j ->> 'to' = 'admin-b@example.test') = 0
  and (select status || '/' || skip_reason from public.email_outbox where idem_key = 'optout') = 'skipped/Member turned this email off');
insert into public.email_outbox (idem_key, type_key, user_id, to_email, comm_delivery_id) values ('design3', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test', 4);
create temp table c24 as select jsonb_array_length(public.email_claim(10, array['something_else'])) n;
select pg_temp.ok('T24 unknown capabilities change nothing', (select n from c24) = 0 and (select status from public.email_outbox where idem_key = 'design3') = 'queued');
create temp table c25 as select jsonb_array_length(public.email_claim(10, null)) n;
select pg_temp.ok('T25 null capabilities behave like an old worker', (select n from c25) = 0 and (select status from public.email_outbox where idem_key = 'design3') = 'queued');
-- ---------- grants and flags ----------
select pg_temp.ok('T26 only the service role can claim',
  has_function_privilege('service_role', 'public.email_claim(integer,text[])', 'execute')
  and not has_function_privilege('anon', 'public.email_claim(integer,text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.email_claim(integer,text[])', 'execute'));
select pg_temp.ok('T27 old claim signature removed (no ambiguous call)', to_regprocedure('public.email_claim(integer)') is null);
select pg_temp.ok('T28 helpers not callable by members or the public',
  not has_function_privilege('anon', 'public.comm_postal_check(text,text[])', 'execute') and not has_function_privilege('authenticated', 'public.comm_design_check(text,text[],text)', 'execute')
  and not has_function_privilege('authenticated', 'public.comm_is_design(text)', 'execute'));
select pg_temp.ok('T29 changed functions keep security definer and empty search_path',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('email_claim','admin_comm_save','admin_comm_template_save','admin_comm_submit','admin_comm_review')));
select pg_temp.ok('T30 rollback table holds the 5 old definitions, hidden from members',
  (select count(*) from public.rollback_marketing_safeguards) = 5 and not has_table_privilege('authenticated', 'public.rollback_marketing_safeguards', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.rollback_marketing_safeguards'::regclass));
