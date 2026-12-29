\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$ begin
  if c is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('test.uid', coalesce(u::text, ''), false); end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
-- people and companies
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1','a'),('00000000-0000-0000-0000-0000000000b2','m'),('00000000-0000-0000-0000-0000000000c3','l'),
  ('00000000-0000-0000-0000-0000000000d4','f'),('00000000-0000-0000-0000-0000000000e5','x'),('00000000-0000-0000-0000-0000000000f6','pl');
insert into public.profiles (id, full_name) select id, 'User ' || email from auth.users;
insert into public.orgs values ('10000000-0000-0000-0000-000000000001','Acme AV','production'),('10000000-0000-0000-0000-000000000002','Brightline','planner'),
  ('10000000-0000-0000-0000-000000000003','Northside Crew','labor'),('10000000-0000-0000-0000-000000000004','Other AV','production');
insert into public.memberships values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','admin',null),
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','member',null),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c3','member',null),
  ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000f6','admin',null),('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000e5','admin',null);
\set A '00000000-0000-0000-0000-0000000000a1'
\set M '00000000-0000-0000-0000-0000000000b2'
\set L '00000000-0000-0000-0000-0000000000c3'
\set F '00000000-0000-0000-0000-0000000000d4'
\set X '00000000-0000-0000-0000-0000000000e5'
\set PL '00000000-0000-0000-0000-0000000000f6'
\set P '10000000-0000-0000-0000-000000000001'
\set V '10000000-0000-0000-0000-000000000003'
insert into public.events (id, name, start_date, end_date, planner_org, production_org) values
  ('20000000-0000-0000-0000-000000000001','Gala',public.pilot_today() - 2, public.pilot_today() - 1,'10000000-0000-0000-0000-000000000002',:'P');
\set E '20000000-0000-0000-0000-000000000001'
insert into public.staffing_requests (id, event_id, labor_org, position, work_date, hours) values
  ('30000000-0000-0000-0000-000000000001',:'E',:'P','A1',public.pilot_today(),10),('30000000-0000-0000-0000-000000000002',:'E',:'P','V1',public.pilot_today(),8),
  ('30000000-0000-0000-0000-000000000003',:'E',:'V','Stagehand',public.pilot_today(),8);
insert into public.offers (id, request_id, event_id, freelancer_id, confirmed_hours) values
  ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',:'E',:'F',10),('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002',:'E',:'M',8);
insert into public.worked_hours (offer_id, event_id, hours, status) values ('40000000-0000-0000-0000-000000000001',:'E',12,'approved'),('40000000-0000-0000-0000-000000000002',:'E',8,'submitted');
insert into public.quotes (id, event_id, status, approved_rev) values ('50000000-0000-0000-0000-000000000001',:'E','approved',1);
insert into public.quote_revisions values ('50000000-0000-0000-0000-000000000001',:'E',1,10000);
insert into public.show_leads values (:'E', public.pilot_today(), :'P', :'F');

-- J1 who can see costs
select pg_temp.as_user(:'A'); set role authenticated;
create temp table ov as select public.job_overview(:'P') j;
reset role;
select pg_temp.as_user(:'M'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_overview(%L)', :'P')), 'J1a plain member cannot see costs');
reset role; select pg_temp.as_user(:'X'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_overview(%L)', :'P')), 'J1b another company''s admin cannot see costs');
reset role; select pg_temp.as_user(:'PL'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_show(%L,%L)', :'P', :'E')), 'J1c the planner (client) cannot see costs or margins');
reset role;
select pg_temp.ok(jsonb_array_length((select j from ov)) = 1, 'J1d company admin sees its show');

-- J2 pay math under an overtime rule
select pg_temp.ok((public.job_pay(12, 50, null, 5, 10, 1.5, null, null)).pay = 650, 'J2a 12 h at $50, OT after 10 h at 1.5x = $650');
select pg_temp.ok((public.job_pay(14, 50, null, null, 8, 1.5, 12, 2)).pay = 900, 'J2b 14 h, 8/12 split 1.5x/2x = 400+300+200');
select pg_temp.ok((public.job_pay(12, null, 600, null, 10, 1.5, null, null)).pay = 780, 'J2c day rate $600 covers 10 h; 2 h OT at $60x1.5 = $780');
select pg_temp.ok((public.job_pay(3, 50, null, 5, 10, 1.5, null, null)).pay = 250, 'J2d minimum 5 h applies');
select pg_temp.ok((public.job_pay(12, 50, null, null, null, 1.5, null, null)).pay = 600 and (public.job_pay(12, 50, null, null, null, 1.5, null, null)).ot_hours = 0, 'J2e company turned overtime off');
select pg_temp.ok((public.job_pay(12, null, null, null, 10, 1.5, null, null)).pay is null, 'J2f no rate = unknown, not zero');

-- J3 numbers before rates
select pg_temp.as_user(:'A'); set role authenticated;
select public.cost_rate_save(:'P', null, 'A1', 50, null, 5);
create temp table s1 as select public.job_show(:'P', :'E') j;
reset role;
select pg_temp.ok(((select j from s1)->>'labor_actual')::numeric = 650, 'J3a approved hours x rate incl. overtime = labor actual');
select pg_temp.ok(((select j from s1)->'flags'->>'hours_waiting')::int = 1 and ((select j from s1)->'flags'->>'missing_rates')::int = 1, 'J3b submitted hours and a position without a rate are flagged');
select pg_temp.ok(((select j from s1)->'flags'->>'ot_hours')::numeric = 2, 'J3c overtime hours flagged');
select pg_temp.ok(((select j from s1)->>'revenue')::numeric = 10000 and ((select j from s1)->>'profit')::numeric = 9350, 'J3d revenue = approved quote; profit = revenue - cost');
select pg_temp.ok(((select j from s1)->'flags'->>'provider_not_invoiced')::boolean, 'J3e outside labor company has not invoiced a finished show');
insert into public.labor_invoices (event_id, labor_org, production_org, total, number) values (:'E', :'V', :'P', 2000, 'LI-1');
select pg_temp.as_user(:'A'); set role authenticated; create temp table s2 as select public.job_show(:'P', :'E') j; reset role;
select pg_temp.ok(((select j from s2)->>'outside_labor')::numeric = 2000 and not ((select j from s2)->'flags'->>'provider_not_invoiced')::boolean, 'J3f outside labor invoice counted');

-- J4 each company sets its own overtime rule; only admins
select pg_temp.as_user(:'M'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_settings_save(%L, 8, 1.5, 12, 2, %L)', :'P', 'admins')), 'J4a a member cannot change settings');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_settings_save(%L, 12, 1.5, 10, 2, %L)', :'P', 'admins')), 'J4b second threshold must come after the first');
select public.job_settings_save(:'P', 8, 1.5, 12, 2, 'admins');
create temp table s3 as select public.job_show(:'P', :'E') j; reset role;
select pg_temp.ok(((select j from s3)->>'labor_actual')::numeric = 700, 'J4c company rule 8/12 recalculates: 8x50 + 4x75 = 700');

-- J5 company chooses approvers
select pg_temp.as_user(:'A'); set role authenticated;
select public.job_settings_save(:'P', 8, 1.5, 12, 2, 'admins_and_listed');
select public.job_approver_set(:'P', :'L', true);
select pg_temp.ok(pg_temp.fails(format('select public.job_approver_set(%L, %L, true)', :'P', :'X')), 'J5a approvers must be company members');
reset role; select pg_temp.as_user(:'L'); set role authenticated;
select pg_temp.ok(not pg_temp.fails(format('select public.job_overview(%L)', :'P')), 'J5b listed approver can see costs');
select pg_temp.ok(pg_temp.fails(format('select public.job_settings_save(%L, 10, 1.5, null, null, %L)', :'P', 'admins')), 'J5c listed approver cannot change settings');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select public.job_approver_set(:'P', :'L', false);
reset role; select pg_temp.as_user(:'L'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_overview(%L)', :'P')), 'J5d removed approver loses access');
reset role;
select pg_temp.ok((select removed_at is not null from public.job_approvers where user_id = :'L'), 'J5e removal is kept as history, not deleted');

-- J6 crew add-on from the phone, queued and retried
select pg_temp.as_user(:'F'); set role authenticated;
create temp table k1 as select public.job_addon_submit(:'E', '60000000-0000-0000-0000-000000000001', 'Extra wireless mic', 2, 'Client asked at FOH',
  :'E' || '/' || :'F' || '/60000000-0000-0000-0000-000000000001.jpg', now() - interval '1 hour') id;
create temp table k2 as select public.job_addon_submit(:'E', '60000000-0000-0000-0000-000000000001', 'Extra wireless mic', 2, null, null, now()) id;
select pg_temp.ok(pg_temp.fails(format('select public.job_addon_submit(%L, gen_random_uuid(), %L, 1, null, %L, now())', :'E', 'x', 'other/path.jpg')), 'J6a photo must be the add-on''s own upload');
reset role;
select pg_temp.ok((select id from k1) = (select id from k2) and (select count(*) from public.job_addons) = 1, 'J6b a retried send keeps one add-on');
select pg_temp.ok((select logged_at < now() - interval '50 minutes' from public.job_addons), 'J6c the tap time from the phone is kept');
select pg_temp.ok((select count(*) from public.notifications where kind = 'job_addon' and user_id = :'A') = 1, 'J6d approvers are notified');
select pg_temp.as_user(:'X'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_addon_submit(%L, gen_random_uuid(), %L, 1, null, null, now())', :'E', 'x')), 'J6e people not on the show cannot log add-ons');
select pg_temp.ok(pg_temp.fails(format('select public.job_addon_submit(%L, %L, %L, 1, null, null, now())', :'E', '60000000-0000-0000-0000-000000000001', 'x')), 'J6f someone else''s key is refused');
reset role;

-- J7 office sets the price
select pg_temp.as_user(:'F'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_addon_decide(%L, true, 150, null)', (select id from k1))), 'J7a crew cannot approve');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_addon_decide(%L, true, null, null)', (select id from k1))), 'J7b approving needs a price');
select public.job_addon_decide((select id from k1), true, 150, null);
reset role;
select pg_temp.ok((select status = 'approved' and unit_price = 150 from public.job_addons), 'J7c approved at the office price');
select pg_temp.ok((select count(*) from public.notifications where kind = 'job_addon_decided' and user_id = :'F') = 1, 'J7d crew member told');

-- J8 billing onto the invoice draft
select pg_temp.as_user(:'A'); set role authenticated;
create temp table b1 as select public.job_addons_bill(:'P', :'E') id;
select pg_temp.ok(pg_temp.fails(format('select public.job_addons_bill(%L, %L)', :'P', :'E')), 'J8a nothing left to bill');
reset role;
select pg_temp.ok((select subtotal = 300 and status = 'draft' and lines->0->>'label' = 'Show-site add-on: Extra wireless mic' from public.invoices where id = (select id from b1)), 'J8b draft invoice gets the add-on line (2 x 150)');
select pg_temp.ok((select status = 'billed' and invoice_id = (select id from b1) from public.job_addons), 'J8c add-on marked billed');
select pg_temp.as_user(:'F'); set role authenticated;
create temp table k3 as select public.job_addon_submit(:'E', '60000000-0000-0000-0000-000000000002', 'Extra cable run', 1, null, null, now()) id;
reset role; grant select on k3 to authenticated; select pg_temp.as_user(:'A'); set role authenticated;
select public.job_addon_decide((select id from k3), true, 80, null);
select public.job_addons_bill(:'P', :'E');
create temp table s4 as select public.job_show(:'P', :'E') j; reset role;
select pg_temp.ok((select subtotal = 380 and jsonb_array_length(lines) = 2 from public.invoices where id = (select id from b1)) and (select count(*) from public.invoices) = 1, 'J8d later add-ons append to the same draft');
select pg_temp.ok(((select j from s4)->>'revenue')::numeric = 10380, 'J8e approved add-ons count as revenue');

-- J9/J10 sub-rentals and other costs
select pg_temp.as_user(:'A'); set role authenticated;
select public.job_subrental_save(:'P', :'E', null, 'Rent-All', 'Two 55in monitors', 450, 'PO-77', public.pilot_today() - 3, public.pilot_today() - 1, 'out');
create temp table cl as select public.job_cost_line_save(:'P', :'E', 'transport', 'actual', 'Box truck', 1, 400) id;
create temp table s5 as select public.job_show(:'P', :'E') j;
select public.job_cost_line_remove(:'P', (select id from cl));
create temp table s6 as select public.job_show(:'P', :'E') j;
select pg_temp.ok(pg_temp.fails(format('select public.job_cost_line_save(%L, %L, %L, %L, %L, 1, 5)', :'P', gen_random_uuid(), 'other', 'actual', 'x')), 'J10a cannot add costs to another company''s show');
reset role;
select pg_temp.ok(((select j from s5)->'flags'->>'subrentals_overdue')::int = 1 and ((select j from s5)->>'subrentals')::numeric = 450, 'J9 overdue sub-rental flagged and costed');
select pg_temp.ok(((select j from s5)->>'cost')::numeric - ((select j from s6)->>'cost')::numeric = 400 and (select removed_at is not null from public.job_cost_lines), 'J10b removed cost line drops out but is kept');

-- J11 audit
select pg_temp.ok((select count(distinct entity) from public.job_cost_audit) >= 5, 'J11a rates, settings, approvers, lines, sub-rentals and add-ons are audited');
select pg_temp.ok(pg_temp.fails('update public.job_cost_audit set action = ''x'''), 'J11b audit log cannot be changed');

-- J12 queued check-in by the lead
select pg_temp.as_user(:'F'); set role authenticated;
select public.job_record_attendance('40000000-0000-0000-0000-000000000002', 'in', now() - interval '2 hours', '70000000-0000-0000-0000-000000000001');
select public.job_record_attendance('40000000-0000-0000-0000-000000000002', 'in', now() - interval '2 hours', '70000000-0000-0000-0000-000000000001');
select pg_temp.ok(pg_temp.fails(format('select public.job_record_attendance(%L, %L, now(), gen_random_uuid())', '40000000-0000-0000-0000-000000000002', 'in')), 'J12a a second, different tap is refused (already in)');
select pg_temp.ok(pg_temp.fails(format('select public.job_record_attendance(%L, %L, now() - interval ''30 hours'', gen_random_uuid())', '40000000-0000-0000-0000-000000000002', 'out')), 'J12b too-old taps go to the attendance correction instead');
reset role;
select pg_temp.ok((select abs(extract(epoch from (time_in - ((now() - interval '2 hours') at time zone 'America/New_York')::time(0)))) < 5 from public.attendance), 'J12c recorded at the tap time, not the send time');
select pg_temp.ok((select count(*) from public.attendance_log) = 1, 'J12d a retried send is recorded once');
select pg_temp.as_user(:'M'); set role authenticated;
select pg_temp.ok(pg_temp.fails(format('select public.job_record_attendance(%L, %L, now(), gen_random_uuid())', '40000000-0000-0000-0000-000000000001', 'in')), 'J12e only the assigned lead can check crew in');
reset role;

-- J13 add-on photos
select pg_temp.as_user(:'F'); set role authenticated;
insert into storage.objects (bucket_id, name) values ('job-addons', :'E' || '/' || :'F' || '/60000000-0000-0000-0000-000000000001.jpg');
select pg_temp.ok(pg_temp.fails(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'job-addons', :'E' || '/' || :'A' || '/60000000-0000-0000-0000-000000000009.jpg')), 'J13a crew upload only into their own folder');
select pg_temp.ok((select count(*) from storage.objects) = 1, 'J13b uploader can see their photo');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok((select count(*) from storage.objects) = 1, 'J13c approver can see add-on photos');
reset role; select pg_temp.as_user(:'M'); set role authenticated;
select pg_temp.ok((select count(*) from storage.objects) = 0, 'J13d other members cannot');
reset role;

-- J14/J15 threshold for warnings; grants
select pg_temp.as_user(:'F'); set role authenticated;
select pg_temp.ok(public.job_ot_threshold(:'E') = 8, 'J14a crew see the overtime threshold (no pay)');
reset role; select pg_temp.as_user(:'X'); set role authenticated;
select pg_temp.ok(public.job_ot_threshold(:'E') is null, 'J14b outsiders see nothing');
select pg_temp.ok(pg_temp.fails(format('select public.job_numbers(%L)', :'E')), 'J15a show numbers only through the approver-checked functions');
select pg_temp.ok(pg_temp.fails('select * from public.job_addons'), 'J15b no direct table access');
reset role; set role anon;
select pg_temp.ok(pg_temp.fails(format('select public.job_overview(%L)', :'P')), 'J15c signed-out visitors cannot call anything');
reset role;
