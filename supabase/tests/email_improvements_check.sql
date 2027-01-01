-- Checks for 20270101230020_email_improvements. One block that always rolls back (final RAISE), so it leaves no data.
-- Uses .invalid addresses; the kick trigger's pg_net call is discarded with the rollback.
-- Passed Jan 1, 2027: a=skipped/On the do-not-email list (added by an admin) | b1=delivered b2=duplicate b3=bounced b4=delivered
--   delivery=bounced suppressed=bounced temp_suppressed=false | c=complained prefs_off=true | f=skipped/Member turned this email off
--   | d_held=2 offer_immediate=true digest_sent=1 items=(2 bullet links, unsafe link -> /notifications) included=2
--   | claimed=2 digest_body_ok=true | kick_state=true | alert=true | grants: only service_role can call email_event.
do $$
declare r text := ''; u uuid; oid bigint; j jsonb; x text;
begin
  select id into u from auth.users where lower(email) = 'myavspace@gmail.com';
  insert into email_suppressions (email, reason) values ('qa-blocked@mavs.invalid', 'manual');
  perform email_enqueue('account_invite', null, 'qa:a', '{}', null, null, null, 'QA-Blocked@mavs.invalid');
  select status || '/' || skip_reason into x from email_outbox where idem_key = 'qa:a'; r := r || 'a=' || x;
  insert into email_outbox (idem_key, type_key, user_id, to_email, status, provider_id, sent_at) values ('qa:b', 'hours', u, 'qa-bounce@mavs.invalid', 'sent', 'prov-qa', now()) returning id into oid;
  r := r || ' | b1=' || email_event('evt1', 'email.delivered', 'prov-qa', array['qa-bounce@mavs.invalid'], null, null);
  r := r || ' b2=' || email_event('evt1', 'email.delivered', 'prov-qa', array['qa-bounce@mavs.invalid'], null, null);
  r := r || ' b3=' || email_event('evt2', 'email.bounced', 'prov-qa', array['qa-bounce@mavs.invalid'], 'mailbox does not exist', 'Permanent');
  r := r || ' b4=' || email_event('evt3', 'email.delivered', 'prov-qa', array['qa-bounce@mavs.invalid'], null, null);
  select delivery into x from email_outbox where id = oid; r := r || ' delivery=' || x;
  r := r || ' suppressed=' || (select reason from email_suppressions where email = 'qa-bounce@mavs.invalid');
  perform email_event('evt4', 'email.bounced', null, array['qa-temp@mavs.invalid'], 'full', 'Temporary');
  r := r || ' temp_suppressed=' || exists(select 1 from email_suppressions where email = 'qa-temp@mavs.invalid');
  insert into comm_prefs (user_id) values (u) on conflict do nothing;
  update comm_prefs set marketing_email = true, email_unsubscribed_at = null, email_reminders = true, reminders_unsubscribed_at = null where user_id = u;
  insert into email_outbox (idem_key, type_key, user_id, to_email, status, provider_id) values ('qa:c', 'announcement', u, 'qa-spam@mavs.invalid', 'sent', 'prov-qa2');
  perform email_event('evt5', 'email.complained', 'prov-qa2', '{}', null, null);
  r := r || ' | c=' || (select reason from email_suppressions where email = 'qa-spam@mavs.invalid') || ' prefs_off=' || (select (not marketing_email and not email_reminders)::text from comm_prefs where user_id = u);
  update comm_prefs set email_reminders = true, reminders_unsubscribed_at = null, email_off = '{checkin_reminder}' where user_id = u;
  perform email_enqueue('checkin_reminder', u, 'qa:f', '{"title":"x"}');
  select status || '/' || skip_reason into x from email_outbox where idem_key = 'qa:f'; r := r || ' | f=' || x;
  update comm_prefs set email_off = '{}', work_digest = true where user_id = u;
  perform email_enqueue('hours', u, 'qa:d1', '{"title":"Alex submitted [hours] for *Show*","link":"/events/1"}');
  perform email_enqueue('application_received', u, 'qa:d2', '{"title":"Sam applied for A1","link":"//evil.example"}');
  perform email_enqueue('offer_received', u, 'qa:d3', '{"title":"New booking offer","link":"/schedule"}');
  r := r || ' | d_held=' || (select count(*) from email_outbox where user_id = u and skip_reason = 'Waiting for the daily summary' and next_attempt_at = 'infinity')
     || ' offer_immediate=' || (select (next_attempt_at <= now())::text from email_outbox where idem_key = 'qa:d3');
  r := r || ' digest_sent=' || email_digest_send(true);
  select vars->>'items' into x from email_outbox where idem_key like 'digest:' || u || ':%'; r := r || ' items=' || replace(x, chr(10), ' ¶ ');
  r := r || ' included=' || (select count(*) from email_outbox where user_id = u and skip_reason = 'Included in the daily summary');
  j := email_claim(100, array['marketing_design_v1']);
  r := r || ' | claimed=' || jsonb_array_length(j) || ' digest_body_ok=' || exists(select 1 from jsonb_array_elements(j) e where e->>'type' = 'daily_digest' and e->>'body' like '%- [Alex submitted (hours) for  Show %](/events/1)%');
  r := r || ' | kick_state=' || (select (last_kick_at > now() - interval '1 minute')::text from email_worker_state);
  insert into email_outbox (idem_key, type_key, to_email, status, updated_at) select 'qa:h' || g, 'hours', 'h@mavs.invalid', 'failed', now() from generate_series(1,3) g;
  perform email_failure_check();
  r := r || ' | alert=' || exists(select 1 from security_alerts where kind = 'email_failures' and at > now() - interval '1 minute');
  r := r || ' | grants anon_event=' || has_function_privilege('anon','public.email_event(text,text,text,text[],text,text)','execute')
     || ' auth_event=' || has_function_privilege('authenticated','public.email_event(text,text,text,text[],text,text)','execute')
     || ' auth_choices=' || has_function_privilege('authenticated','public.set_email_choices(text[],boolean)','execute')
     || ' anon_supp_tbl=' || has_table_privilege('anon','public.email_suppressions','select');
  raise exception 'RESULT: %', r;
end $$;
