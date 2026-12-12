-- Run of show: permission, integrity, DST, concurrency, delegation, notification and grant tests (local throwaway DB).
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000a4'),('00000000-0000-0000-0000-0000000000a5'),('00000000-0000-0000-0000-0000000000a6');
-- a1 production admin, a2 production in-house tech (crew in room A), a3 planner member, a4 outsider, a5 labor provider member, a6 freelancer crew in room B
insert into public.orgs values ('00000000-0000-0000-0000-0000000000f1','Northwind','production'),('00000000-0000-0000-0000-0000000000f2','Acme','planner'),('00000000-0000-0000-0000-0000000000f3','Lakeside','labor');
insert into public.memberships values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1','admin',null),('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a2','member',null),
  ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000a3','member',null),('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000a5','member',null);
insert into public.labor_roster values ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a2',true);
insert into public.events values ('00000000-0000-0000-0000-0000000000e1','Summit', current_date, current_date + 3, '00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000e2','Other', current_date, current_date, '00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f1');
update public.feature_flags set status = 'on' where key in ('ros');
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', u)::text, true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c then raise notice 'PASS %', m; else raise exception 'FAIL %', m; end if; end $$;
create function pg_temp.fails(q text, pat text, m text) returns void language plpgsql as $$ begin execute q; raise exception 'FAIL % (no error)', m; exception when others then
  if sqlerrm like 'FAIL %' then raise; end if; if sqlerrm !~* pat then raise exception 'FAIL % (wrong error: %)', m, sqlerrm; end if; raise notice 'PASS %', m; end $$;
\set A1 '00000000-0000-0000-0000-0000000000a1'
\set E1 '00000000-0000-0000-0000-0000000000e1'

-- flag off blocks everything
update public.feature_flags set status = 'off' where key = 'ros';
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails($$select public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'Ballroom A', null, null, null)$$, 'off', 'flag off: room create denied'); rollback;
update public.feature_flags set status = 'on', allow_users = '{00000000-0000-0000-0000-0000000000a1}' where key = 'ros';
update public.feature_flags set status = 'off' where key = 'ros';
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails($$select public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'Ballroom A', null, null, null)$$, 'off', 'flag off: allow_users cannot override'); rollback;
update public.feature_flags set status = 'on', allow_users = '{}' where key = 'ros';

-- producer creates rooms; others can't
begin; select pg_temp.as_user(:'A1');
  create temp table rooms as select public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'Ballroom A', 'L1', 500, null) as a, public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'Breakout B', null, null, null) as b;
commit;
select a as room_a, b as room_b from rooms \gset
select public.ros_room_save('00000000-0000-0000-0000-0000000000e2', null, 'Hall', null, null, null) as room_other from (select pg_temp.as_user(:'A1')) x \gset
reset role;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); select pg_temp.fails($$select public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'X', null, null, null)$$, 'production company', 'in-house tech cannot add rooms'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); select pg_temp.fails($$select public.ros_room_save('00000000-0000-0000-0000-0000000000e1', null, 'X', null, null, null)$$, 'production company', 'outsider cannot add rooms'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); select pg_temp.ok((select count(*) from public.event_rooms) = 0, 'outsider reads no rooms'); rollback;

-- integrity: composite FKs
select pg_temp.fails(format($$insert into public.ros_items (event_id, room_id, day, starts, starts_at, kind, title, position) values ('00000000-0000-0000-0000-0000000000e1', %L, current_date, '09:00', now(), 'segment', 'x', 0)$$, :'room_other'), 'foreign key', 'item cannot point at another show''s room');
insert into public.staffing_requests (id, event_id, labor_org, position, work_date) values
  ('00000000-0000-0000-0000-0000000000c1', :'E1', '00000000-0000-0000-0000-0000000000f1', 'A1', current_date + 1),
  ('00000000-0000-0000-0000-0000000000c2', :'E1', '00000000-0000-0000-0000-0000000000f3', 'V1', current_date + 1);
select pg_temp.fails(format($$update public.staffing_requests set room_id = %L where id = '00000000-0000-0000-0000-0000000000c1'$$, :'room_other'), 'foreign key', 'staffing request cannot use another show''s room');
update public.staffing_requests set room_id = :'room_a' where id = '00000000-0000-0000-0000-0000000000c1';
update public.staffing_requests set room_id = :'room_b' where id = '00000000-0000-0000-0000-0000000000c2';
insert into public.offers (request_id, event_id, freelancer_id, status) values ('00000000-0000-0000-0000-0000000000c1', :'E1', '00000000-0000-0000-0000-0000000000a2', 'confirmed'),
  ('00000000-0000-0000-0000-0000000000c2', :'E1', '00000000-0000-0000-0000-0000000000a6', 'confirmed');

-- items, versions, conflict, audit
begin; select pg_temp.as_user(:'A1');
  select pg_temp.ok(public.ros_items_replace(:'E1', :'room_a', current_date + 1, 0, '[{"starts":"09:00","ends":"10:30","kind":"segment","title":"Opening keynote"},{"starts":"23:00","ends":"02:00","ends_next_day":true,"kind":"strike","title":"Strike"}]'::jsonb) = 1, 'producer saves items (version 0 -> 1)');
  select pg_temp.ok((select ends_at - starts_at from public.ros_items where title = 'Strike') = interval '3 hours', 'overnight item spans midnight');
  select pg_temp.fails(format($$select public.ros_items_replace(%L, %L, current_date + 1, 0, '[]'::jsonb)$$, :'E1', :'room_a'), 'ROS_CONFLICT', 'stale version rejected');
  select pg_temp.fails(format($$select public.ros_items_replace(%L, %L, current_date + 1, 1, '[{"starts":"10:00","ends":"09:00","title":"bad"}]'::jsonb)$$, :'E1', :'room_a'), 'check', 'end before start rejected');
commit;
reset role;
select pg_temp.ok((select count(*) from public.activity where action = 'ros_items_replaced') = 1, 'audit row written in the same transaction');
select pg_temp.ok((select count(*) from public.notifications where kind = 'ros_changed' and user_id = '00000000-0000-0000-0000-0000000000a2') = 1, 'crew in room A notified');
select pg_temp.ok((select count(*) from public.notifications where kind = 'ros_changed' and user_id = '00000000-0000-0000-0000-0000000000a6') = 0, 'crew in room B not notified');
begin; select pg_temp.as_user(:'A1'); select public.ros_items_replace(:'E1', :'room_a', current_date + 1, 1, '[{"starts":"09:15","ends":"10:30","title":"Opening keynote"}]'::jsonb); commit; reset role;
select pg_temp.ok((select count(*) from public.notifications where kind = 'ros_changed' and user_id = '00000000-0000-0000-0000-0000000000a2') = 1, 'second change within 30 minutes deduplicated');

-- reads: in-house tech only room A; freelancer only room B; labor provider (request in B) reads B
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
  select pg_temp.ok((select array_agg(name order by name) from public.event_rooms) = '{"Ballroom A"}', 'in-house tech reads only their room');
  select pg_temp.fails(format($$select public.ros_items_replace(%L, %L, current_date + 1, 2, '[]'::jsonb)$$, :'E1', :'room_a'), 'not allowed', 'in-house tech cannot edit'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6'); select pg_temp.ok((select array_agg(name) from public.event_rooms) = '{"Breakout B"}', 'freelancer reads only their room'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5'); select pg_temp.ok((select array_agg(name) from public.event_rooms) = '{"Breakout B"}', 'labor provider reads rooms with its requests'); rollback;

-- delegation: planner editor for room B only; stale delegation ignored
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3'); select pg_temp.ok((select count(*) from public.event_rooms) = 0, 'planner reads nothing without sharing'); rollback;
begin; select pg_temp.as_user(:'A1'); select public.ros_access_set(:'E1', :'room_b', '00000000-0000-0000-0000-0000000000f2', 'editor'); commit; reset role;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
  select pg_temp.ok((select array_agg(name) from public.event_rooms) = '{"Breakout B"}', 'room-scoped delegation reads that room only');
  select pg_temp.ok(public.ros_items_replace(:'E1', :'room_b', current_date + 1, 0, '[{"starts":"13:00","title":"Panel"}]'::jsonb) = 1, 'room editor can edit its room');
  select pg_temp.fails(format($$select public.ros_items_replace(%L, %L, current_date + 1, 2, '[]'::jsonb)$$, :'E1', :'room_a'), 'not allowed', 'room editor cannot edit another room'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5'); select pg_temp.fails(format($$select public.ros_access_set(%L, null, '00000000-0000-0000-0000-0000000000f3', 'editor')$$, :'E1'), 'production admin', 'only production admins delegate'); rollback;
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails(format($$select public.ros_access_set(%L, null, '00000000-0000-0000-0000-0000000000f9', 'viewer')$$, :'E1'), 'not on this show', 'cannot delegate to a company not on the show'); rollback;
update public.events set planner_org = '00000000-0000-0000-0000-0000000000f9' where id = :'E1';
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3'); select pg_temp.ok((select count(*) from public.event_rooms) = 0, 'stale delegation ignored after the planner changes'); rollback;
update public.events set planner_org = '00000000-0000-0000-0000-0000000000f2' where id = :'E1';

-- DST (America/Chicago 2026: gap Mar 8 02:00-03:00, overlap Nov 1 01:00-02:00; London Mar 29 / Oct 25)
select pg_temp.fails($$select public.ros_resolve('2026-03-08', '02:30', 'America/Chicago', 0::smallint)$$, 'ROS_GAP', 'spring-forward gap rejected');
select pg_temp.ok(public.ros_resolve('2026-11-01', '01:30', 'America/Chicago', 1::smallint) - public.ros_resolve('2026-11-01', '01:30', 'America/Chicago', 0::smallint) = interval '1 hour', 'fall-back overlap: fold 1 is one hour after fold 0');
select pg_temp.ok(public.ros_resolve('2026-11-01', '01:30', 'America/Chicago', 0::smallint) = '2026-11-01 06:30+00', 'fold 0 = first occurrence (CDT)');
select pg_temp.ok(public.ros_resolve('2026-07-01', '09:00', 'Asia/Kolkata', 0::smallint) = '2026-07-01 03:30+00', 'non-DST zone with half-hour offset');
select pg_temp.fails($$select public.ros_resolve('2026-03-29', '01:30', 'Europe/London', 0::smallint)$$, 'ROS_GAP', 'gap in another zone (London) rejected');
select pg_temp.ok(public.ros_resolve('2026-10-25', '01:30', 'Europe/London', 1::smallint) - public.ros_resolve('2026-10-25', '01:30', 'Europe/London', 0::smallint) = interval '1 hour', 'London overlap folds');
select pg_temp.ok(public.ros_resolve('2026-11-01', '23:00', 'America/Chicago', 0::smallint) = '2026-11-02 05:00+00', 'normal time after the overlap');

-- time zone: no direct writes; change recomputes; stale versions refused
grant select, update on public.events to authenticated;  -- stand-in for any client update right on events; the trigger must still refuse
begin; select pg_temp.as_user(:'A1');
  select pg_temp.fails(format($$update public.events set timezone = 'Europe/London' where id = %L$$, :'E1'), 'recomputes every room', 'direct timezone write blocked (client role)');
  select set_config('mavs.ros_tz_change', 'on', true);
  select pg_temp.fails(format($$update public.events set timezone = 'Europe/London' where id = %L$$, :'E1'), 'recomputes every room', 'caller-set setting cannot bypass the timezone guard');
rollback; reset role;
revoke select, update on public.events from authenticated;
-- time zone reads: only people who may read the show; flag included
begin; select pg_temp.as_user(:'A1'); select pg_temp.ok(public.ros_event_tz(:'E1') = 'America/Chicago', 'producer reads the show time zone'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); select pg_temp.ok(public.ros_event_tz(:'E1') is null, 'outsider gets no time zone'); rollback;
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails(format($$select public.ros_event_tz_internal(%L)$$, :'E1'), 'permission denied', 'internal time zone helper not callable'); rollback;
begin; select pg_temp.as_user(:'A1');
  select public.ros_event_tz_set(:'E1', 'America/New_York', (select jsonb_object_agg(id::text, ros_version) from public.event_rooms where event_id = :'E1'));
  select pg_temp.ok((select starts_at from public.ros_items where title = 'Opening keynote') = ((current_date + 1) + time '09:15') at time zone 'America/New_York', 'instants recomputed, wall time kept');
  select pg_temp.fails(format($$select public.ros_event_tz_set(%L, 'Europe/London', '{}'::jsonb)$$, :'E1'), 'ROS_CONFLICT', 'time zone change needs current room versions');
rollback; reset role;

-- grants: no direct table writes; anon can't call RPCs; internal helper not callable
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails(format($$insert into public.event_rooms (event_id, name) values (%L, 'Direct')$$, :'E1'), 'permission denied', 'direct table insert denied'); rollback;
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails($$update public.ros_items set title = 'x'$$, 'permission denied', 'direct table update denied'); rollback;
begin; set local role anon; select pg_temp.fails(format($$select public.ros_room_save(%L, null, 'X', null, null, null)$$, :'E1'), 'permission denied', 'anon cannot execute RPCs'); rollback;
begin; select pg_temp.as_user(:'A1'); select pg_temp.fails(format($$select public.ros_notify(%L, %L, current_date, 'x')$$, :'E1', :'room_a'), 'permission denied', 'internal notify helper not callable'); rollback;

-- room delete keeps requests, nulls only room_id
begin; select pg_temp.as_user(:'A1');
  select pg_temp.fails(format($$select public.ros_room_delete(%L, %L, false)$$, :'E1', :'room_a'), 'Detach them first', 'room in use cannot be removed without detaching');
  select public.ros_room_delete(:'E1', :'room_a', true);
commit; reset role;
select pg_temp.ok((select event_id is not null and room_id is null from public.staffing_requests where id = '00000000-0000-0000-0000-0000000000c1'), 'deleting a room nulls only room_id');

-- fall-back day: an interval whose end wall time is earlier than its start (01:30 first -> 01:10 second) is valid
update public.events set start_date = '2026-11-01', end_date = '2026-11-01' where id = '00000000-0000-0000-0000-0000000000e2';
begin; select pg_temp.as_user(:'A1');
  select public.ros_room_save('00000000-0000-0000-0000-0000000000e2', null, 'Fallback Hall', null, null, null) as room_fb \gset
  select pg_temp.ok(public.ros_items_replace('00000000-0000-0000-0000-0000000000e2', :'room_fb', '2026-11-01', 0,
    '[{"starts":"01:30","ends":"01:10","start_fold":0,"end_fold":1,"kind":"segment","title":"Across the change"}]'::jsonb) = 1, 'fall-back: 01:30 (first) -> 01:10 (second) accepted');
  select pg_temp.ok((select ends_at - starts_at from public.ros_items where title = 'Across the change') = interval '40 minutes', 'fall-back interval is 40 real minutes');
  select pg_temp.fails(format($$select public.ros_items_replace('00000000-0000-0000-0000-0000000000e2', %L, '2026-11-01', 1, '[{"starts":"01:30","ends":"01:10","start_fold":1,"end_fold":0,"kind":"segment","title":"Backwards"}]'::jsonb)$$, :'room_fb'), 'check|before|end', 'fall-back: second 01:30 -> first 01:10 rejected (ends before start)');
commit; reset role;

-- crew room assignment: producer only, same show only, audited
update public.events set start_date = current_date, end_date = current_date + 3 where id = '00000000-0000-0000-0000-0000000000e2';
insert into public.staffing_requests (id, event_id, labor_org, position, work_date) values ('00000000-0000-0000-0000-0000000000c9', :'E1', '00000000-0000-0000-0000-0000000000f3', 'V2', current_date);
begin; select pg_temp.as_user(:'A1'); select public.ros_assign_room(:'E1', '00000000-0000-0000-0000-0000000000c9', :'room_b'); commit; reset role;
select pg_temp.ok((select room_id from public.staffing_requests where id = '00000000-0000-0000-0000-0000000000c9') = :'room_b'::uuid, 'producer assigns a crew request to a room');
begin; select pg_temp.as_user(:'A1');
  select pg_temp.fails(format($$select public.ros_assign_room(%L, '00000000-0000-0000-0000-0000000000c9', %L)$$, :'E1', :'room_fb'), 'Room not found', 'room of another show refused');
  select pg_temp.fails(format($$select public.ros_assign_room('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c9', %L)$$, :'room_fb'), 'Crew request not found', 'request of another show refused');
  select public.ros_assign_room(:'E1', '00000000-0000-0000-0000-0000000000c9', null);
commit; reset role;
select pg_temp.ok((select room_id is null from public.staffing_requests where id = '00000000-0000-0000-0000-0000000000c9'), 'assignment cleared');
select pg_temp.ok((select count(*) from public.activity where action = 'ros_room_assigned') = 2, 'assignments audited');
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); select pg_temp.fails(format($$select public.ros_assign_room(%L, '00000000-0000-0000-0000-0000000000c9', %L)$$, :'E1', :'room_b'), 'Only the production company', 'in-house technician refused'); rollback;
begin; select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3'); select pg_temp.fails(format($$select public.ros_assign_room(%L, '00000000-0000-0000-0000-0000000000c9', %L)$$, :'E1', :'room_b'), 'Only the production company', 'planner refused'); rollback;
