-- Floor plans: flag, reservation, storage policies (with negatives), verifier, immutability, publish, reads, deletes,
-- pins, cleanup and grants (local throwaway DB, never the pilot). Concurrency is in plans_concurrency.sh.
\set ON_ERROR_STOP 1
\set A1 '00000000-0000-0000-0000-0000000000a1'
\set A2 '00000000-0000-0000-0000-0000000000a2'
\set A3 '00000000-0000-0000-0000-0000000000a3'
\set A4 '00000000-0000-0000-0000-0000000000a4'
\set A5 '00000000-0000-0000-0000-0000000000a5'
\set A6 '00000000-0000-0000-0000-0000000000a6'
\set A7 '00000000-0000-0000-0000-0000000000a7'
\set E1 '00000000-0000-0000-0000-0000000000e1'
\set E2 '00000000-0000-0000-0000-0000000000e2'
insert into auth.users select ('00000000-0000-0000-0000-0000000000a' || n)::uuid from generate_series(1, 7) n;
-- a1 production admin, a2 in-house tech (crew room A), a3 planner, a4 outsider, a5 labor provider (request in room A),
-- a6 freelancer (crew room B), a7 production staff (not admin, not tech)
insert into public.orgs values ('00000000-0000-0000-0000-0000000000f1','Northwind','production'),('00000000-0000-0000-0000-0000000000f2','Acme','planner'),('00000000-0000-0000-0000-0000000000f3','Lakeside','labor');
insert into public.memberships values ('00000000-0000-0000-0000-0000000000f1',:'A1','admin',null),('00000000-0000-0000-0000-0000000000f1',:'A2','member',null),
  ('00000000-0000-0000-0000-0000000000f2',:'A3','member',null),('00000000-0000-0000-0000-0000000000f3',:'A5','member',null),('00000000-0000-0000-0000-0000000000f1',:'A7','member',null);
insert into public.labor_roster values ('00000000-0000-0000-0000-0000000000f1',:'A2',true);
insert into public.events values (:'E1','Summit', current_date, current_date + 3, '00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f1'),
  (:'E2','Other', current_date, current_date, '00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f1');
update public.feature_flags set status = 'on' where key in ('ros', 'floor_plans');
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', u)::text, true) $$;
create function pg_temp.as_service() returns void language sql as $$ select set_config('role','service_role',true), set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c then raise notice 'PASS %', m; else raise exception 'FAIL %', m; end if; end $$;
create function pg_temp.fails(q text, pat text, m text) returns void language plpgsql as $$ begin execute q; raise exception 'FAIL % (no error)', m; exception when others then
  if sqlerrm like 'FAIL %' then raise; end if; if sqlerrm !~* pat then raise exception 'FAIL % (wrong error: %)', m, sqlerrm; end if; raise notice 'PASS %', m; end $$;
create function pg_temp.put(p text, etag text, sz int) returns void language sql as $$ insert into storage.objects (bucket_id, name, metadata) values ('room-plans', p, json_build_object('eTag', etag, 'size', sz)) $$;

-- rooms, crew
begin; select pg_temp.as_user(:'A1');
select public.ros_room_save(:'E1', null, 'Ballroom A', null, null, null) as ra \gset
select public.ros_room_save(:'E1', null, 'Breakout B', null, null, null) as rb \gset
select public.ros_room_save(:'E2', null, 'Hall', null, null, null) as rc \gset
commit;
insert into public.staffing_requests (id, event_id, labor_org, position, work_date, room_id) values
  ('00000000-0000-0000-0000-00000000aa01', :'E1', '00000000-0000-0000-0000-0000000000f1', 'A1', current_date, :'ra'),
  ('00000000-0000-0000-0000-00000000aa02', :'E1', '00000000-0000-0000-0000-0000000000f3', 'V1', current_date, :'ra'),
  ('00000000-0000-0000-0000-00000000aa03', :'E1', '00000000-0000-0000-0000-0000000000f3', 'L1', current_date, :'rb');
insert into public.offers (request_id, event_id, freelancer_id, status) values ('00000000-0000-0000-0000-00000000aa01', :'E1', :'A2', 'confirmed'),
  ('00000000-0000-0000-0000-00000000aa03', :'E1', :'A6', 'confirmed');

-- ---------- flag off ----------
update public.feature_flags set status = 'off' where key = 'floor_plans';
begin; select pg_temp.as_user(:'A1');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'Plan', 'application/pdf', 1000)$$, :'E1', :'ra'), 'off', 'flag off: reserve denied');
select pg_temp.ok(not public.plan_can_read(:'E1', :'ra'), 'flag off: no read');
rollback;
update public.feature_flags set status = 'off', allow_users = array[:'A1'::uuid] where key = 'floor_plans';
begin; select pg_temp.as_user(:'A1');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'Plan', 'application/pdf', 1000)$$, :'E1', :'ra'), 'off', 'flag off: allow_users cannot override');
rollback;
update public.feature_flags set status = 'on', allow_users = '{}' where key = 'floor_plans';
update public.feature_flags set status = 'off' where key = 'ros';
begin; select pg_temp.as_user(:'A1');
select pg_temp.ok(not public.plan_can_edit(:'E1', :'ra'), 'run of show off: plans off too (depends on rooms)');
rollback;
update public.feature_flags set status = 'on' where key = 'ros';

-- ---------- reserve ----------
begin; select pg_temp.as_user(:'A1');
select plan_id as p1, path as p1path from public.room_plan_reserve(:'E1', :'ra', 'Ballroom A main', 'application/pdf', 1234) \gset
select pg_temp.ok(:'p1path' = :'E1' || '/' || :'ra' || '/' || :'p1' || '.pdf', 'reserve: server-chosen path bound to event/room/row');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'text/html', 10)$$, :'E1', :'ra'), 'PDF, PNG', 'reserve: type outside allow-list denied');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 26214401)$$, :'E1', :'ra'), '25 MB', 'reserve: oversize denied');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'rc'), 'Room not found', 'reserve: room of another event denied');
commit;
begin; select pg_temp.as_user(:'A7');
select plan_id as p7, path as p7path from public.room_plan_reserve(:'E1', :'ra', 'Staff upload', 'image/png', 500) \gset
select pg_temp.ok(true, 'reserve: production staff allowed');
commit;
begin; select pg_temp.as_user(:'A2'); select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'ra'), 'Not allowed', 'reserve: in-house tech denied'); rollback;
begin; select pg_temp.as_user(:'A3'); select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'ra'), 'Not allowed', 'reserve: planner without delegation denied'); rollback;
begin; select pg_temp.as_user(:'A4'); select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'ra'), 'Not allowed', 'reserve: outsider denied'); rollback;
begin; set local role anon; select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'ra'), 'permission denied', 'reserve: anon has no execute'); rollback;

-- ---------- direct writes ----------
begin; select pg_temp.as_user(:'A1');
select pg_temp.fails(format($$update public.room_plans set status = 'verified' where id = %L$$, :'p1'), 'permission denied', 'table: direct status update denied');
select pg_temp.fails(format($$insert into public.room_plans (event_id, room_id, title, storage_path, mime, bytes, uploaded_by) values (%L, %L, 'x', 'x', 'application/pdf', 1, %L)$$, :'E1', :'ra', :'A1'), 'permission denied', 'table: direct insert denied');
select pg_temp.fails(format($$select public.room_plan_mark_verified(%L, %L, gen_random_uuid(), 'e', 1234)$$, :'p1', :'A1'), 'permission denied', 'verifier RPC not callable by users');
select pg_temp.fails($$select * from public.plans_cleanup_claim(10)$$, 'permission denied', 'cleanup RPC not callable by users');
rollback;

-- ---------- storage upload policies ----------
begin; select pg_temp.as_user(:'A1');
select pg_temp.fails(format($$select pg_temp.put(%L, 'e', 5)$$, :'E1' || '/' || :'ra' || '/00000000-0000-0000-0000-00000000dead.pdf'), 'row-level security', 'storage: unreserved path denied');
select pg_temp.fails(format($$select pg_temp.put(%L, 'e', 5)$$, :'p7path'), 'row-level security', 'storage: another user''s reserved path denied');
select pg_temp.fails(format($$select pg_temp.put(%L, 'e', 5)$$, 'elsewhere/' || :'p1' || '.pdf'), 'row-level security', 'storage: path outside reservation denied');
select pg_temp.put(:'p1path', 'etag-1', 1234); select pg_temp.ok(true, 'storage: uploader writes the reserved path');
select pg_temp.fails(format($$select pg_temp.put(%L, 'etag-x', 1234)$$, :'p1path'), 'duplicate|unique', 'storage: second upload to the same name denied');
update storage.objects set metadata = '{"eTag":"evil","size":1234}' where name = :'p1path';
select pg_temp.ok((select metadata->>'eTag' from storage.objects where name = :'p1path') = 'etag-1', 'storage: no update policy (uploader cannot overwrite metadata)');
commit;
select pg_temp.ok((select metadata->>'eTag' from storage.objects where name = :'p1path') = 'etag-1', 'storage: object identity unchanged after update attempt');
update public.room_plans set created_at = now() - interval '31 minutes' where id = :'p7';
begin; select pg_temp.as_user(:'A7'); select pg_temp.fails(format($$select pg_temp.put(%L, 'e', 500)$$, :'p7path'), 'row-level security', 'storage: reservation older than 30 minutes denied'); rollback;
update public.room_plans set created_at = now() where id = :'p7';
update public.feature_flags set status = 'off' where key = 'floor_plans';
begin; select pg_temp.as_user(:'A7'); select pg_temp.fails(format($$select pg_temp.put(%L, 'e', 500)$$, :'p7path'), 'row-level security', 'storage: flag off blocks upload'); rollback;
begin; select pg_temp.as_user(:'A1'); select pg_temp.ok((select count(*) from storage.objects where name = :'p1path') = 0, 'storage: flag off blocks read (no signed URL)'); rollback;
update public.feature_flags set status = 'on' where key = 'floor_plans';
begin; select pg_temp.as_user(:'A7'); select pg_temp.put(:'p7path', 'etag-7', 500); commit;

-- ---------- pending visibility ----------
begin; select pg_temp.as_user(:'A7');
select pg_temp.ok((select count(*) from public.room_plans where id = :'p1') = 0, 'read: another user''s pending row hidden');
select pg_temp.ok((select count(*) from storage.objects where name = :'p1path') = 0, 'read: another user''s pending object hidden');
select pg_temp.ok((select count(*) from storage.objects where name = :'p7path') = 1, 'read: own pending object visible');
rollback;

-- ---------- verifier (service role) ----------
select id as o1 from storage.objects where name = :'p1path' \gset
select id as o7 from storage.objects where name = :'p7path' \gset
begin; select pg_temp.as_service();
select pg_temp.fails(format($$select public.room_plan_mark_verified(%L, %L, %L, 'etag-1', 1234)$$, :'p1', :'A7', :'o1'), 'not found', 'verify: wrong actor rejected');
select pg_temp.fails(format($$select public.room_plan_mark_verified(%L, %L, gen_random_uuid(), 'etag-1', 1234)$$, :'p1', :'A1'), 'changed', 'verify: different object id rejected');
select pg_temp.fails(format($$select public.room_plan_mark_verified(%L, %L, %L, 'etag-1', 999)$$, :'p1', :'A1', :'o1'), 'Size', 'verify: size mismatch rejected');
select public.room_plan_mark_verified(:'p1', :'A1', :'o1', 'etag-1', 1234);
select pg_temp.ok((select status from public.room_plans where id = :'p1') = 'verified', 'verify: verified with recorded identity');
select pg_temp.ok(current_setting('request.jwt.claims', true) = '{"role":"service_role"}', 'verify: caller claims restored');
commit;
delete from public.memberships where user_id = :'A7';
begin; select pg_temp.as_service();
select pg_temp.fails(format($$select public.room_plan_mark_verified(%L, %L, %L, 'etag-7', 500)$$, :'p7', :'A7', :'o7'), 'Not allowed', 'verify: actor who lost access rejected');
rollback;
insert into public.memberships values ('00000000-0000-0000-0000-0000000000f1', :'A7', 'member', null);
begin; select pg_temp.as_service(); select public.room_plan_mark_verified(:'p7', :'A7', :'o7', 'etag-7', 500); commit;

-- ---------- publish ----------
begin; select pg_temp.as_user(:'A1');
select plan_id as p2, path as p2path from public.room_plan_reserve(:'E1', :'ra', 'Unverified', 'application/pdf', 10) \gset
select pg_temp.fails(format($$select public.room_plan_publish(%L)$$, :'p2'), 'not verified', 'publish: unverified plan fails');
select pg_temp.ok(public.room_plan_publish(:'p1') = 1, 'publish: first version is v1');
commit;
begin; select pg_temp.as_user(:'A2'); select pg_temp.fails(format($$select public.room_plan_publish(%L)$$, :'p7'), 'Not allowed', 'publish: in-house tech denied'); rollback;
update storage.objects set metadata = '{"eTag":"swapped","size":500}' where name = :'p7path';
begin; select pg_temp.as_user(:'A7'); select pg_temp.fails(format($$select public.room_plan_publish(%L)$$, :'p7'), 'changed after verification', 'publish: replaced object fails'); rollback;
update storage.objects set metadata = '{"eTag":"etag-7","size":500}' where name = :'p7path';
begin; select pg_temp.as_user(:'A7'); select pg_temp.ok(public.room_plan_publish(:'p7') = 2, 'publish: second version is v2'); commit;
select pg_temp.ok((select count(*) from public.room_plans where room_id = :'ra' and is_current) = 1 and (select status from public.room_plans where id = :'p1') = 'superseded', 'publish: one current, previous superseded');
select pg_temp.ok((select count(*) from public.activity where action = 'plan_published') = 2, 'publish: audit rows');
select pg_temp.ok((select count(*) from public.notifications where kind = 'plan_published' and user_id = :'A2') = 1, 'publish: crew notified once (deduplicated)');
select pg_temp.ok((select count(*) from public.notifications where kind = 'plan_published' and user_id = :'A6') = 0, 'publish: crew in another room not notified');

-- ---------- reads after publish ----------
begin; select pg_temp.as_user(:'A2');
select pg_temp.ok((select count(*) from public.room_plans where room_id = :'ra') = 2, 'read: crew in the room sees published and superseded');
select pg_temp.ok((select count(*) from storage.objects where name = :'p7path') = 1, 'read: crew can sign the current object');
rollback;
begin; select pg_temp.as_user(:'A5'); select pg_temp.ok((select count(*) from public.room_plans where room_id = :'ra') = 2, 'read: labor provider with a request in the room'); rollback;
begin; select pg_temp.as_user(:'A6'); select pg_temp.ok((select count(*) from public.room_plans where room_id = :'ra') = 0 and (select count(*) from storage.objects where name = :'p7path') = 0, 'read: crew of another room sees nothing'); rollback;
begin; select pg_temp.as_user(:'A4'); select pg_temp.ok((select count(*) from public.room_plans) = 0 and (select count(*) from storage.objects) = 0, 'read: outsider sees nothing'); rollback;
begin; select pg_temp.as_user(:'A3'); select pg_temp.ok((select count(*) from public.room_plans) = 0, 'read: planner without delegation sees nothing'); rollback;
begin; select pg_temp.as_user(:'A1'); select public.ros_access_set(:'E1', :'rb', '00000000-0000-0000-0000-0000000000f2', 'editor'); commit;
begin; select pg_temp.as_user(:'A3');
select pg_temp.ok((select count(*) from public.room_plans where room_id = :'ra') = 0, 'read: planner delegated to room B still can''t see room A');
select pg_temp.fails(format($$select * from public.room_plan_reserve(%L, %L, 'x', 'application/pdf', 10)$$, :'E1', :'ra'), 'Not allowed', 'reserve: planner editor denied outside their room');
select plan_id as p3 from public.room_plan_reserve(:'E1', :'rb', 'Breakout plan', 'image/jpeg', 10) \gset
select pg_temp.ok(true, 'reserve: planner editor allowed in their room');
commit;

-- ---------- deletes ----------
begin; select pg_temp.as_user(:'A7'); with d as (delete from storage.objects where name = :'p2path' returning 1) select pg_temp.ok(count(*) = 0, 'storage: can''t delete another user''s pending object') from d; rollback;
begin; select pg_temp.as_user(:'A1'); with d as (delete from storage.objects where name = :'p1path' returning 1) select pg_temp.ok(count(*) = 0, 'storage: can''t delete a superseded object') from d; rollback;
begin; select pg_temp.as_user(:'A7'); select pg_temp.fails(format($$select public.room_plan_delete_version(%L)$$, :'p1'), 'production admin', 'delete version: staff denied'); rollback;
begin; select pg_temp.as_user(:'A1');
select pg_temp.fails(format($$select public.room_plan_delete_version(%L)$$, :'p7'), 'old version', 'delete version: current version protected');
select public.room_plan_delete_version(:'p1');
select pg_temp.ok((select count(*) from public.room_plans where id = :'p1') = 0, 'delete version: removed version hidden from readers');
commit;
select pg_temp.ok((select status from public.room_plans where id = :'p1') = 'deleted', 'delete version: admin removes an old version manually');

-- ---------- pins ----------
begin; select pg_temp.as_user(:'A7');
select public.room_plan_pins_replace(:'p7', '[{"x":0.5,"y":0.25,"label":"FOH","kind":"foh"},{"x":0.1,"y":0.9,"label":"Dock 4","kind":"dock"}]');
select pg_temp.ok((select count(*) from public.room_plan_pins where plan_id = :'p7') = 2, 'pins: editor saves pins');
select pg_temp.fails(format($$select public.room_plan_pins_replace(%L, '[{"x":1.5,"y":0,"label":"x"}]')$$, :'p7'), 'check', 'pins: out-of-range rejected');
commit;
begin; select pg_temp.as_user(:'A2');
select pg_temp.ok((select count(*) from public.room_plan_pins) = 2, 'pins: crew in the room can read');
select pg_temp.fails(format($$select public.room_plan_pins_replace(%L, '[]')$$, :'p7'), 'Not allowed', 'pins: crew cannot edit');
rollback;

-- ---------- cleanup (failed artifacts only; never superseded) ----------
begin; select pg_temp.as_user(:'A1');
select plan_id as p4, path as p4path from public.room_plan_reserve(:'E1', :'ra', 'Old pending', 'application/pdf', 10) \gset
select plan_id as p5 from public.room_plan_reserve(:'E1', :'ra', 'Fresh pending', 'application/pdf', 10) \gset
select pg_temp.put(:'p4path', 'e4', 10);
commit;
-- p6: superseded long ago (must never be claimed)
begin; select pg_temp.as_user(:'A1');
select plan_id as p6, path as p6path from public.room_plan_reserve(:'E1', :'rb', 'Old version', 'application/pdf', 10) \gset
select pg_temp.put(:'p6path', 'e6', 10); commit;
select id as o6 from storage.objects where name = :'p6path' \gset
begin; select pg_temp.as_service(); select public.room_plan_mark_verified(:'p6', :'A1', :'o6', 'e6', 10); commit;
begin; select pg_temp.as_user(:'A1'); select public.room_plan_publish(:'p6'); commit;
update public.room_plans set status = 'superseded', is_current = false, created_at = now() - interval '2 years', published_at = now() - interval '2 years' where id = :'p6';
update storage.objects set created_at = now() - interval '2 years' where name = :'p6path';
update public.room_plans set created_at = now() - interval '3 hours' where id = :'p4';
update storage.objects set created_at = now() - interval '3 hours' where name = :'p4path';
insert into storage.objects (bucket_id, name, metadata, created_at) values ('room-plans', 'orphan/x.pdf', '{}', now() - interval '3 hours'), ('room-plans', 'orphan/fresh.pdf', '{}', now());
update public.room_plans set status = 'verified', verified_at = now() - interval '8 days', object_id = gen_random_uuid(), object_etag = 'x' where id = :'p3';
begin; select pg_temp.as_service();
create temp table claimed as select * from public.plans_cleanup_claim(500);
select pg_temp.ok(exists (select 1 from claimed where path = :'p4path'), 'cleanup: stale pending claimed');
select pg_temp.ok((select status from public.room_plans where id = :'p4') = 'deleted' and (select status from public.room_plans where id = :'p3') = 'deleted', 'cleanup: stale pending and 7-day verified marked deleted');
select pg_temp.ok((select status from public.room_plans where id = :'p5') = 'pending', 'cleanup: fresh pending untouched');
select pg_temp.ok(not exists (select 1 from claimed where path = :'p6path') and (select status from public.room_plans where id = :'p6') = 'superseded', 'cleanup: old superseded version never claimed');
select pg_temp.ok(exists (select 1 from claimed where path = 'orphan/x.pdf') and not exists (select 1 from claimed where path = 'orphan/fresh.pdf'), 'cleanup: old orphan object claimed, fresh one left');
select pg_temp.ok(not exists (select 1 from claimed c join public.room_plans p on p.storage_path = c.path where p.status in ('published','superseded')), 'cleanup: no published or superseded path returned');
commit;

-- ---------- grants ----------
select pg_temp.ok(not has_table_privilege('authenticated', 'public.room_plans', 'insert,update,delete'), 'grants: no table writes for authenticated');
select pg_temp.ok(not has_table_privilege('anon', 'public.room_plans', 'select'), 'grants: anon has no select');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.plan_notify(uuid,uuid,text)', 'execute'), 'grants: internal notify not callable');
select pg_temp.ok((select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'room_plans_obj_%' and cmd = 'UPDATE') = 0, 'grants: no storage update policy');
select pg_temp.ok((select count(*) from pg_policies where schemaname = 'storage' and policyname like 'room_plans_obj_%' and coalesce(qual, '') || coalesce(with_check, '') like '%plan_%') = 3, 'storage policies all go through flag-checking helpers');
