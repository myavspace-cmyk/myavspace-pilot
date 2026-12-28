\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$ begin
  if c is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
-- helper to act as a signed-in member
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('test.uid', u, false); end $$;
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'

-- P1 no devices -> no outbox
insert into public.notifications (user_id, kind, title, link) values (:'A', 'offer', 'New offer', '/schedule');
select pg_temp.ok((select count(*) from public.push_outbox) = 0, 'P1 no device: notification does not queue a ping');

-- P2 subscribe: bad endpoints refused, good accepted, as authenticated only
select pg_temp.as_user(:'A');
set role authenticated;
do $$ begin perform public.push_subscribe('https://evil.example/fcm.googleapis.com/x'); raise exception 'should fail'; exception when others then if sqlerrm like 'should fail' then raise; end if; end $$;
do $$ begin perform public.push_subscribe('http://fcm.googleapis.com/fcm/send/x'); raise exception 'should fail'; exception when others then if sqlerrm like 'should fail' then raise; end if; end $$;
select public.push_subscribe('https://fcm.googleapis.com/fcm/send/device-a-1', 'Android');
do $$ begin perform * from public.push_subscriptions; raise exception 'should fail'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.push_claim(10); raise exception 'should fail'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.push_kick(); raise exception 'should fail'; exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.ok((select count(*) from public.push_subscriptions where user_id = :'A') = 1, 'P2 good endpoint saved; bad endpoints refused; tables and worker functions closed to members');

-- P3 default prefs: urgent pings, work/all don't (with quiet hours off for timing)
update public.push_prefs set quiet_on = false where user_id = :'A';
insert into public.notifications (user_id, kind, title, link) values (:'A', 'call_change', 'Call moved to 6 AM', '/schedule'), (:'A', 'quote', 'Quote received', '/quotes'), (:'A', 'suggestion', 'Tip', null);
select pg_temp.ok((select count(*) from public.push_outbox where user_id = :'A') = 1 and (select urgent from public.push_outbox where kind = 'call_change'), 'P3 default level: only the urgent call change pings');

-- P4 level work and all
update public.push_prefs set level = 'work' where user_id = :'A';
insert into public.notifications (user_id, kind, title) values (:'A', 'quote', 'Quote 2'), (:'A', 'suggestion', 'Tip 2');
select pg_temp.ok((select count(*) from public.push_outbox where kind = 'quote') = 1 and (select count(*) from public.push_outbox where kind = 'suggestion') = 0, 'P4a work level adds work updates only');
update public.push_prefs set level = 'all' where user_id = :'A';
insert into public.notifications (user_id, kind, title) values (:'A', 'suggestion', 'Tip 3');
select pg_temp.ok((select count(*) from public.push_outbox where kind = 'suggestion') = 1, 'P4b all level pings everything');

-- P5 quiet hours: computed send_after
update public.push_prefs set quiet_on = true, quiet_start = '22:00', quiet_end = '07:00', urgent_in_quiet = false, tz = 'America/New_York' where user_id = :'A';
select pg_temp.ok(public.push_send_after(:'A', false, '2026-12-29 03:30:00+00') = '2026-12-29 12:00:00+00', 'P5a 22:30 New York -> held until 07:00 New York');
select pg_temp.ok(public.push_send_after(:'A', false, '2026-12-29 04:30:00+00') = '2026-12-29 12:00:00+00', 'P5b 23:30 (before midnight) -> next morning 07:00');
select pg_temp.ok(public.push_send_after(:'A', false, '2026-12-29 18:00:00+00') = '2026-12-29 18:00:00+00', 'P5c 13:00 -> now');
select pg_temp.ok(public.push_send_after(:'A', true, '2026-12-29 03:30:00+00') = '2026-12-29 12:00:00+00', 'P5d urgent held when member did not allow urgent in quiet hours');
update public.push_prefs set urgent_in_quiet = true where user_id = :'A';
select pg_temp.ok(public.push_send_after(:'A', true, '2026-12-29 03:30:00+00') = '2026-12-29 03:30:00+00', 'P5e urgent allowed through quiet hours');
update public.push_prefs set quiet_start = '13:00', quiet_end = '15:00' where user_id = :'A';
select pg_temp.ok(public.push_send_after(:'A', false, '2026-12-29 19:00:00+00') = '2026-12-29 20:00:00+00', 'P5f same-day window 13-15: 14:00 -> 15:00');
select pg_temp.ok(public.push_send_after(:'B', false, '2026-12-29 03:30:00+00') = '2026-12-29 12:00:00+00', 'P5g no prefs row -> default quiet 22-07 New York');

-- P6 prefs setter validation
select pg_temp.as_user(:'A'); set role authenticated;
do $$ begin perform public.set_my_push_prefs('loud', true, '22:00', '07:00', true, 'America/New_York'); raise exception 'should fail'; exception when others then if sqlerrm = 'should fail' then raise; end if; end $$;
do $$ begin perform public.set_my_push_prefs('urgent', true, '25:00', '07:00', true, 'America/New_York'); raise exception 'should fail'; exception when others then if sqlerrm = 'should fail' then raise; end if; end $$;
do $$ begin perform public.set_my_push_prefs('urgent', true, '22:00', '07:00', true, 'Mars/Base'); raise exception 'should fail'; exception when others then if sqlerrm = 'should fail' then raise; end if; end $$;
select public.set_my_push_prefs('urgent', false, '21:30', '06:45', false, 'America/Chicago');
select pg_temp.ok((select (p->>'level') = 'urgent' and (p->>'quiet_start') = '21:30' and (p->>'tz') = 'America/Chicago' and (p->>'devices')::int = 1 and (p->>'service_on')::boolean = false from (select public.my_push_prefs() p) x), 'P6 prefs validated, saved and read back (service off)');
reset role;

-- P7 worker: claim groups per person, marks, take returns once with safe links
update public.push_outbox set send_after = now() - interval '1 minute';
insert into public.push_outbox (user_id, kind, title, link, urgent) values (:'A', 'offer', 'Evil link', '//evil.example/x', true), (:'A', 'offer', 'Backslash link', '/\evil.example', true);
set role service_role;
create temp table c as select public.push_claim(50) j;
reset role;
select pg_temp.ok(jsonb_array_length((select j from c)) = 1 and jsonb_array_length((select j->0->'ids' from c)) = (select count(*) from public.push_outbox where status = 'sending') and jsonb_array_length((select j->0->'devices' from c)) = 1, 'P7a one batch for the person, all due pings, with their device');
set role service_role;
select public.push_mark((select array(select jsonb_array_elements_text(j->0->'ids')::bigint) from c), true);
reset role;
select pg_temp.as_user(:'B'); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.push_take()) = 0, 'P7b another member gets none of them');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
create temp table t1 as select public.push_take() j;
create temp table t2 as select public.push_take() j;
reset role;
select pg_temp.ok(jsonb_array_length((select j from t1)) = 5, 'P7c take returns at most 5');
select pg_temp.ok(not exists (select 1 from t1, jsonb_array_elements(j) e where e->>'link' not like '/%' or e->>'link' like '//%' or e->>'link' like '/\%'), 'P7d unsafe links replaced with /notifications');
select pg_temp.ok(not exists (select 1 from t1 a, t2 b, jsonb_array_elements(a.j) x, jsonb_array_elements(b.j) y where x->>'id' = y->>'id'), 'P7e each ping shown once');

-- P8 failures: retry with backoff, permanent fail, gone device removed
insert into public.push_outbox (user_id, kind, title) values (:'A', 'offer', 'retry me');
set role service_role;
create temp table c2 as select public.push_claim(50) j;
select public.push_mark((select array(select jsonb_array_elements_text(j->0->'ids')::bigint) from c2), false, '503', false);
reset role;
select pg_temp.ok((select status = 'queued' and send_after > now() and last_error = '503' from public.push_outbox where title = 'retry me'), 'P8a temporary failure re-queued with backoff');
update public.push_outbox set send_after = now() - interval '1 second' where title = 'retry me';
set role service_role;
create temp table c3 as select public.push_claim(50) j;
select public.push_mark((select array(select jsonb_array_elements_text(j->0->'ids')::bigint) from c3), false, '403 Forbidden', true);
reset role;
create temp table dev as select id from public.push_subscriptions limit 1;
grant select on dev to service_role;
set role service_role;
select public.push_device_result((select id from dev), false, true);
reset role;
select pg_temp.ok((select status from public.push_outbox where title = 'retry me') = 'failed' and (select count(*) from public.push_subscriptions) = 0, 'P8b permanent failure stops; gone device removed');

-- P9 test ping rate limit and requirements
select pg_temp.as_user(:'A'); set role authenticated;
do $$ begin perform public.push_test(); raise exception 'should fail'; exception when others then if sqlerrm = 'should fail' then raise; end if; end $$;
select public.push_subscribe('https://web.push.apple.com/device-a-2', 'iPhone or iPad');
select public.push_test(); select public.push_test(); select public.push_test();
do $$ begin perform public.push_test(); raise exception 'should fail'; exception when others then if sqlerrm = 'should fail' then raise; end if; end $$;
reset role;
select pg_temp.ok((select count(*) from public.push_outbox where kind = 'push_test') = 3, 'P9 test ping needs a device; at most 3 in 10 minutes');

-- P10 device moves to whoever subscribes it; max 10 devices
select pg_temp.as_user(:'B'); set role authenticated;
select public.push_subscribe('https://web.push.apple.com/device-a-2', 'iPhone');
reset role;
select pg_temp.ok((select user_id from public.push_subscriptions where endpoint like '%device-a-2') = :'B', 'P10a re-registering moves the device to the signed-in account');
select pg_temp.as_user(:'B'); set role authenticated;
select public.push_subscribe('https://fcm.googleapis.com/fcm/send/b-' || g) from generate_series(1, 12) g;
reset role;
select pg_temp.ok((select count(*) from public.push_subscriptions where user_id = :'B') = 10, 'P10b at most 10 devices per person');

-- P11 kick: off -> nothing; on without vault -> nothing; on with vault -> one call with secret header
delete from net.calls;
insert into public.push_outbox (user_id, kind, title) values (:'B', 'offer', 'due');
select public.push_kick();
select pg_temp.ok((select count(*) from net.calls) = 0, 'P11a switched off: worker not called');
update public.pilot_settings set value = 'webpush' where key = 'push_provider';
select public.push_kick();
select pg_temp.ok((select count(*) from net.calls) = 0, 'P11b on but no Vault entries: worker not called');
insert into vault.decrypted_secrets values ('push_worker_url', 'https://example.test/functions/v1/send-push'), ('push_worker_secret', 's3cret');
select public.push_kick();
select pg_temp.ok((select count(*) from net.calls) = 1 and (select headers->>'x-worker-secret' from net.calls) = 's3cret', 'P11c on with Vault: one worker call with the shared secret');

-- P12 a failing ping never breaks the notification insert
alter table public.push_outbox add constraint t_block check (title <> 'boom');
insert into public.notifications (user_id, kind, title) values (:'B', 'offer', 'boom');
alter table public.push_outbox drop constraint t_block;
select pg_temp.ok((select count(*) from public.notifications where title = 'boom') = 1, 'P12 ping failure does not block the notification');

-- P13 anon can't call member functions
set role anon;
do $$ begin perform public.my_push_prefs(); raise exception 'should fail'; exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.ok(true, 'P13 signed-out (anon) role cannot call member functions');
select pg_temp.ok((select count(*) from cron.jobs where name in ('mavs-push-worker','mavs-push-prune')) = 2, 'P14 schedules registered');
