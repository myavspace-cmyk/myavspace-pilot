-- Email notifications checks. Runs in one block and always rolls back (the final RAISE), so it leaves no data.
-- Expected (Dec 8, 2026): offer+post rows=1 | reminder=skipped | dup=1 | claim(off)=0 | claim(on)>=1 | marks=sent,queued
--   | anon/auth cannot read the outbox or call the worker RPCs | unsubscribe reminders turns email_allowed off | event update/cancel notify everyone on the show.
do $$
declare u uuid; e uuid; r text := ''; n int; j jsonb; tok text;
begin
  select id into u from auth.users where email like '%@example.com' order by created_at limit 1;
  insert into notifications (user_id, kind, title, link) values (u, 'offer', 'TEST offer', '/schedule');
  insert into notifications (user_id, kind, title, link) values (u, 'post', 'TEST post', '/bulletin');
  select count(*) into n from email_outbox where user_id = u and vars->>'title' like 'TEST%'; r := r || 'offer+post rows=' || n;
  insert into comm_prefs (user_id) values (u) on conflict (user_id) do nothing;
  update comm_prefs set email_reminders = false where user_id = u;
  insert into notifications (user_id, kind, title, link) values (u, 'checkin_due', 'TEST rem', '/x');
  select r || ' | reminder=' || status into r from email_outbox where vars->>'title' = 'TEST rem';
  perform email_enqueue('offer_received', u, 'dup-test', '{}'); perform email_enqueue('offer_received', u, 'dup-test', '{}');
  select count(*) into n from email_outbox where idem_key = 'dup-test'; r := r || ' | dup=' || n;
  update pilot_settings set value = 'none' where key = 'email_provider';
  j := email_claim(50); r := r || ' | claim(off)=' || jsonb_array_length(j);
  update pilot_settings set value = 'resend' where key = 'email_provider';
  j := email_claim(50); r := r || ' | claim(on)=' || jsonb_array_length(j);
  perform email_mark((j->0->>'id')::bigint, true, 'prov1', null, false);
  perform email_mark((j->1->>'id')::bigint, false, null, 'boom', false);
  select string_agg(status, ',' order by id) into tok from email_outbox where id in ((j->0->>'id')::bigint, (j->1->>'id')::bigint);
  r := r || ' | marks=' || tok;
  r := r || ' | anon_sel=' || has_table_privilege('anon','public.email_outbox','select') || ' auth_sel=' || has_table_privilege('authenticated','public.email_outbox','select')
    || ' auth_claim=' || has_function_privilege('authenticated','public.email_claim(integer)','execute');
  update comm_prefs set email_reminders = true, reminders_unsubscribed_at = null where user_id = u;
  select unsub_token into tok from comm_prefs where user_id = u;
  r := r || ' | unsub=' || comm_unsubscribe_category(tok, 'reminders');
  r := r || ' allowed_after=' || email_allowed(u, 'reminder') || ' essential_unsub=' || comm_unsubscribe_category(tok, 'transaction');
  select id into e from events order by created_at limit 1;
  update events set venue = coalesce(venue, '') || ' (test)' where id = e;
  select count(*) into n from notifications where event_id = e and kind = 'event_updated';
  r := r || ' | event_updated=' || n || ' of ' || (select count(*) from event_people(e));
  raise exception 'RESULT: %', r;
end $$;
