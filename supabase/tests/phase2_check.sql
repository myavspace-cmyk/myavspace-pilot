-- Phase 2a check: inventory, kits, gear lists from quotes and changes, availability, and who can see what.
-- Runs as each fictional user by setting the JWT claims. Staging only; run phase2_cleanup.sql before and after.
create temp table t_results (n serial, name text, ok boolean, detail text);
grant all on t_results to authenticated; grant usage on sequence t_results_n_seq to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into t_results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail);
$$;

-- fictional companies
insert into public.orgs (id, name, kind) values
 ('00000000-0000-0000-0000-0000000000a1', 'QA Planner Co', 'planner'),
 ('00000000-0000-0000-0000-0000000000b1', 'QA Production Co', 'production'),
 ('00000000-0000-0000-0000-0000000000c1', 'QA Labor One', 'labor'),
 ('00000000-0000-0000-0000-0000000000c2', 'QA Labor Two', 'labor');

-- fictional people: invites first (the invite gate checks them), then accounts
insert into public.pilot_invites (email, full_name, org_id, role, freelancer_of) values
 ('qa.planner@example.com', 'QA Planner', '00000000-0000-0000-0000-0000000000a1', 'admin', null),
 ('qa.prodadmin@example.com', 'QA Prod Admin', '00000000-0000-0000-0000-0000000000b1', 'admin', null),
 ('qa.laborcoord@example.com', 'QA Labor Coordinator', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.prodmember@example.com', 'QA Prod Member', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.teammember@example.com', 'QA Team Member', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.out1@example.com', 'QA Outside One', '00000000-0000-0000-0000-0000000000c1', 'admin', null),
 ('qa.out2@example.com', 'QA Outside Two', '00000000-0000-0000-0000-0000000000c2', 'admin', null),
 ('qa.free1@example.com', 'QA Freelancer One', null, 'member', '00000000-0000-0000-0000-0000000000c1'),
 ('qa.free2@example.com', 'QA Freelancer Two', null, 'member', '00000000-0000-0000-0000-0000000000c2'),
 ('qa.warehouse@example.com', 'QA Warehouse Manager', '00000000-0000-0000-0000-0000000000b1', 'member', null);
insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, json_build_object('full_name', u.email)::jsonb, now(), now()
from (values
 ('00000000-0000-0000-0000-000000000001'::uuid, 'qa.planner@example.com'),
 ('00000000-0000-0000-0000-000000000002'::uuid, 'qa.prodadmin@example.com'),
 ('00000000-0000-0000-0000-000000000003'::uuid, 'qa.laborcoord@example.com'),
 ('00000000-0000-0000-0000-000000000004'::uuid, 'qa.prodmember@example.com'),
 ('00000000-0000-0000-0000-000000000005'::uuid, 'qa.teammember@example.com'),
 ('00000000-0000-0000-0000-000000000006'::uuid, 'qa.out1@example.com'),
 ('00000000-0000-0000-0000-000000000007'::uuid, 'qa.out2@example.com'),
 ('00000000-0000-0000-0000-000000000008'::uuid, 'qa.free1@example.com'),
 ('00000000-0000-0000-0000-000000000009'::uuid, 'qa.free2@example.com'),
 ('00000000-0000-0000-0000-000000000010'::uuid, 'qa.warehouse@example.com')) u(id, email);
insert into public.profiles (id, full_name, email) select id, email, email from auth.users where email like 'qa.%@example.com' on conflict (id) do nothing;
insert into public.memberships (org_id, user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'admin'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000002', 'admin'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000003', 'member'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000004', 'member'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000005', 'member'),
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000006', 'admin'),
 ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000007', 'admin'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000010', 'member')
on conflict do nothing;
insert into public.labor_roster (labor_org, user_id) values
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000008'),
 ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000009')
on conflict do nothing;

create or replace function pg_temp.fails(p_sql text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return true; end $$;

insert into public.events (id, name, venue, city, start_date, end_date, planner_org, production_org, status) values
 ('00000000-0000-0000-0000-0000000000e1', 'QA Gear Show One', 'QA Hall', 'Orlando, FL', current_date + 30, current_date + 31,
  '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'quoted'),
 ('00000000-0000-0000-0000-0000000000e2', 'QA Gear Show Two', 'QA Hall', 'Orlando, FL', current_date + 32, current_date + 33,
  '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'quoted');

set role authenticated;
do $t$
declare n int; ok boolean; r record; v_spk uuid; v_con uuid; v_kit uuid; v_kit2 uuid; q1 uuid; q2 uuid; s1 uuid; s2 uuid; s3 uuid; v_ch uuid; v_line uuid;
  P constant uuid := '00000000-0000-0000-0000-0000000000b1';
  E1 constant uuid := '00000000-0000-0000-0000-0000000000e1'; E2 constant uuid := '00000000-0000-0000-0000-0000000000e2';
  U_PLAN constant uuid := '00000000-0000-0000-0000-000000000001'; U_ADMIN constant uuid := '00000000-0000-0000-0000-000000000002';
  U_LAB constant uuid := '00000000-0000-0000-0000-000000000003'; U_MEM constant uuid := '00000000-0000-0000-0000-000000000004';
  U_TECH constant uuid := '00000000-0000-0000-0000-000000000005'; U_OUT constant uuid := '00000000-0000-0000-0000-000000000006';
  U_WH constant uuid := '00000000-0000-0000-0000-000000000010';
begin
  -- setup: departments and the in-house team
  perform pg_temp.as_user(U_ADMIN);
  perform public.set_member_department(P, U_LAB, 'labor');
  perform public.set_member_department(P, U_WH, 'warehouse');
  perform public.add_team_member(P, U_TECH);

  -- inventory
  perform pg_temp.as_user(U_WH);
  v_spk := public.save_inventory_item(P, null, 'QA Speaker', null, 4, null, true);
  v_con := public.save_inventory_item(P, null, 'QA Console', null, 1, 'Digital desk', true);
  perform pg_temp.chk('Warehouse manager added inventory items', (select count(*) = 2 from public.inventory_items where org_id = P));
  perform pg_temp.chk('Duplicate item name is refused', pg_temp.fails(format('select public.save_inventory_item(%L, null, %L, null, 1, null, true)', P, ' qa  speaker ')));
  perform pg_temp.chk('Direct table writes are blocked', pg_temp.fails(format('insert into public.inventory_items (org_id, name) values (%L, %L)', P, 'Sneaky')));
  perform pg_temp.as_user(U_ADMIN);
  perform public.save_inventory_item(P, v_con, 'QA Console', null, 2, 'Digital desk', true);
  perform pg_temp.chk('Company admin can edit inventory', (select quantity = 2 from public.inventory_items where id = v_con));
  perform pg_temp.as_user(U_WH);
  perform public.save_inventory_item(P, v_con, 'QA Console', null, 1, 'Digital desk', true);

  perform pg_temp.as_user(U_MEM);
  perform pg_temp.chk('Other office staff cannot change inventory', pg_temp.fails(format('select public.save_inventory_item(%L, null, %L, null, 1, null, true)', P, 'Mic')));
  select count(*) into n from public.inventory_items where org_id = P;
  perform pg_temp.chk('Other office staff can view inventory', n = 2, n::text);
  perform pg_temp.as_user(U_LAB);
  select count(*) into n from public.inventory_items where org_id = P;
  perform pg_temp.chk('Labor coordinator can view inventory', n = 2, n::text);
  perform pg_temp.chk('Labor coordinator cannot change inventory', pg_temp.fails(format('select public.save_inventory_item(%L, null, %L, null, 1, null, true)', P, 'Mic')));
  perform pg_temp.as_user(U_TECH);
  select count(*) into n from public.inventory_items;
  perform pg_temp.chk('In-house technician cannot see inventory', n = 0, n::text);
  perform pg_temp.as_user(U_OUT);
  select count(*) into n from public.inventory_items;
  perform pg_temp.chk('Outside labor company cannot see inventory', n = 0, n::text);
  perform pg_temp.as_user(U_PLAN);
  select count(*) into n from public.inventory_items;
  perform pg_temp.chk('Planner cannot see inventory', n = 0, n::text);

  -- kits
  perform pg_temp.as_user(U_WH);
  v_kit := public.save_kit(P, null, 'Main Stage Audio', null, jsonb_build_array(jsonb_build_object('item_id', v_spk, 'qty', 2), jsonb_build_object('item_id', v_con, 'qty', 1)));
  perform pg_temp.chk('Warehouse manager saved a kit', (select count(*) = 2 from public.kit_items where kit_id = v_kit));
  perform pg_temp.as_user(U_MEM);
  perform pg_temp.chk('Other office staff cannot change kits', pg_temp.fails(format('select public.delete_kit(%L)', v_kit)));

  -- quote approval drafts the gear list
  perform pg_temp.as_user(U_ADMIN);
  q1 := public.save_quote(E1, null, 'QA AV package', '[{"label":"Main stage audio","qty":2,"rate":500},{"label":"Lighting package","qty":1,"rate":300}]'::jsonb, 0, null, null, true);
  perform pg_temp.as_user(U_PLAN);
  perform public.approve_quote_rev(q1, 1);
  perform pg_temp.as_user(U_LAB);
  select count(*) into n from public.gear_sections where event_id = E1 and source = 'quote';
  perform pg_temp.chk('Approving the quote drafted one gear section per quote line', n = 2, n::text);
  select id into s1 from public.gear_sections where event_id = E1 and line_no = 1;
  select id into s2 from public.gear_sections where event_id = E1 and line_no = 2;
  perform pg_temp.chk('Same-name kit is suggested, not applied', (select suggested_kit = v_kit and kit_id is null from public.gear_sections where id = s1));
  perform pg_temp.chk('Quote quantity is kept for reference', (select quote_qty = 2 from public.gear_sections where id = s1));
  perform pg_temp.chk('Default hold is 1 prep day and 1 return day', (select prep_days = 1 and return_days = 1 from public.event_gear where event_id = E1));
  perform pg_temp.as_user(U_WH);
  select count(*) into n from public.notifications where user_id = U_WH and kind = 'gear' and event_id = E1;
  perform pg_temp.chk('Warehouse manager was notified', n = 1, n::text);
  perform pg_temp.as_user(U_MEM);
  select count(*) into n from public.notifications where user_id = U_MEM and kind = 'gear';
  perform pg_temp.chk('Other office staff are not notified about gear', n = 0, n::text);
  perform pg_temp.as_user(U_PLAN);
  select count(*) into n from public.gear_sections;
  perform pg_temp.chk('Planner cannot see the gear list', n = 0, n::text);
  perform pg_temp.chk('Planner cannot check availability', pg_temp.fails(format('select * from public.gear_availability(%L)', E1)));
  perform pg_temp.as_user(U_TECH);
  select count(*) into n from public.gear_sections;
  perform pg_temp.chk('In-house technician cannot see the gear list', n = 0, n::text);

  -- filling sections
  perform pg_temp.as_user(U_MEM);
  perform pg_temp.chk('Other office staff cannot edit the gear list', pg_temp.fails(format('select public.set_gear_line(%L, %L, 1)', s1, v_spk)));
  perform pg_temp.as_user(U_LAB);
  perform pg_temp.chk('Labor coordinator cannot change the hold days', pg_temp.fails(format('select public.set_gear_window(%L, 2, 2)', E1)));
  perform pg_temp.as_user(U_WH);
  perform public.apply_kit(s1, v_kit, true);
  perform pg_temp.chk('Applying a kit added its items', (select count(*) = 2 and sum(qty) = 3 from public.gear_lines where section_id = s1));
  perform pg_temp.chk('The quote line is remembered for that kit', exists (select 1 from public.kit_matches where org_id = P and kit_id = v_kit and label_norm = 'main stage audio'));
  perform public.set_gear_line(s2, v_con, 1);
  perform public.set_gear_line(s2, v_con, 0);
  perform pg_temp.chk('Quantity 0 removes a line', not exists (select 1 from public.gear_lines where section_id = s2));
  s3 := public.add_gear_section(E1, 'QA Spares');
  perform pg_temp.chk('Warehouse manager added a manual section', (select source = 'manual' from public.gear_sections where id = s3));
  perform public.delete_gear_section(s3);

  -- the remembered match fills in the next show automatically (case and spacing ignored)
  perform pg_temp.as_user(U_ADMIN);
  q2 := public.save_quote(E2, null, 'QA AV package 2', '[{"label":"MAIN  stage audio ","qty":1,"rate":500}]'::jsonb, 0, null, null, true);
  perform pg_temp.as_user(U_PLAN);
  perform public.approve_quote_rev(q2, 1);
  perform pg_temp.as_user(U_WH);
  select id into s3 from public.gear_sections where event_id = E2 and line_no = 1;
  perform pg_temp.chk('Remembered kit filled the next show', (select kit_id = v_kit and flag = 'kit_filled' from public.gear_sections where id = s3)
    and (select count(*) = 2 from public.gear_lines where section_id = s3));

  -- availability across overlapping shows
  select * into r from public.gear_availability(E2) where item_id = v_spk;
  perform pg_temp.chk('Overlapping show holds 2 of 4 speakers; none short', r.needed = 2 and r.elsewhere = 2 and r.available = 2 and r.short = 0, row_to_json(r)::text);
  perform public.set_gear_line(s3, v_spk, 3);
  select * into r from public.gear_availability(E2) where item_id = v_spk;
  perform pg_temp.chk('Needing 3 speakers shows 1 short', r.short = 1, row_to_json(r)::text);
  select * into r from public.gear_availability(E2) where item_id = v_con;
  perform pg_temp.chk('Only console is on the other show, so console is 1 short', r.short = 1, row_to_json(r)::text);
  select count(*) into n from public.warehouse_shortages(P) where event_id = E2;
  perform pg_temp.chk('Shortage list shows the second show', n = 2, n::text);
  perform public.set_gear_window(E1, 0, 0);
  perform public.set_gear_window(E2, 0, 1);
  select * into r from public.gear_availability(E2) where item_id = v_spk;
  perform pg_temp.chk('With no prep or return days, back-to-back shows do not overlap', r.elsewhere = 0 and r.short = 0, row_to_json(r)::text);
  perform public.set_gear_window(E1, 1, 1);
  perform public.set_gear_window(E2, 1, 1);
  perform pg_temp.as_user(U_LAB);
  select count(*) into n from public.gear_availability(E2);
  perform pg_temp.chk('Labor coordinator can view availability', n = 2, n::text);

  -- prep status
  perform pg_temp.as_user(U_WH);
  select id into v_line from public.gear_lines where section_id = s1 and item_id = v_spk;
  perform pg_temp.chk('Damaged needs a note', pg_temp.fails(format('select public.set_gear_status(%L, %L, null)', v_line, 'damaged')));
  perform public.set_gear_status(v_line, 'pulled', null);
  perform pg_temp.chk('Pulled gear cannot be removed', pg_temp.fails(format('select public.set_gear_line(%L, %L, 0)', s1, v_spk)));
  perform pg_temp.chk('A section with pulled gear cannot be deleted', pg_temp.fails(format('select public.delete_gear_section(%L)', s1)));

  perform pg_temp.chk('Direct status updates are blocked', pg_temp.fails(format('update public.gear_lines set status = %L where id = %L', 'loaded', v_line)));
  perform public.set_gear_status(v_line, 'returned', null);
  select * into r from public.gear_availability(E2) where item_id = v_spk;
  perform pg_temp.chk('Returned gear no longer counts against other shows', r.elsewhere = 0, row_to_json(r)::text);

  -- approved change adds a flagged section
  perform pg_temp.as_user(U_PLAN);
  v_ch := public.request_change(E1, 'QA more mics', null);
  perform pg_temp.as_user(U_ADMIN);
  perform public.propose_change(v_ch, '[{"label":"Extra wireless mics","qty":4,"rate":50}]'::jsonb, 0, null, null, null);
  perform pg_temp.as_user(U_PLAN);
  perform public.respond_change(v_ch, 1, 'approve', null);
  perform pg_temp.as_user(U_WH);
  select id into s3 from public.gear_sections where change_id = v_ch;
  perform pg_temp.chk('Approved change added a flagged gear section', (select source = 'change' and flag = 'change' and label = 'Extra wireless mics' from public.gear_sections where id = s3));
  select count(*) into n from public.notifications where user_id = U_WH and kind = 'gear' and event_id = E1;
  perform pg_temp.chk('Warehouse manager was notified about the change', n = 2, n::text);
  perform public.clear_gear_flag(s3);
  perform pg_temp.chk('Warehouse manager cleared the flag', (select flag is null from public.gear_sections where id = s3));

  -- save a section as a new kit
  perform public.set_gear_line(s2, v_con, 1);
  v_kit2 := public.save_section_as_kit(s2, null);
  perform pg_temp.chk('Section saved as a kit named after the quote line', (select name = 'Lighting package' from public.kits where id = v_kit2)
    and exists (select 1 from public.kit_matches where kit_id = v_kit2 and label_norm = 'lighting package'));

  -- deleting a kit keeps show gear
  perform public.delete_kit(v_kit);
  perform pg_temp.chk('Deleting a kit keeps the gear already on shows', (select count(*) = 2 from public.gear_lines where section_id = s1)
    and (select kit_id is null from public.gear_sections where id = s1));

  -- inactive items are skipped when a kit fills in
  perform public.save_inventory_item(P, v_con, 'QA Console', null, 1, null, false);
  perform public.apply_kit(s3, v_kit2, false);
  perform pg_temp.chk('Inactive items are skipped when applying a kit', not exists (select 1 from public.gear_lines where section_id = s3));
  perform pg_temp.chk('Not remembered when not asked', not exists (select 1 from public.kit_matches where label_norm = 'extra wireless mics'));
end $t$;
reset role;
select pg_temp.chk('Anonymous visitors cannot run gear functions', not has_function_privilege('anon', 'public.gear_availability(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.draft_gear_sections(uuid, text, uuid, jsonb)', 'execute')
  and not has_table_privilege('anon', 'public.gear_lines', 'select'));
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t_results order by n;
