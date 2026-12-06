-- Phase 4 check (4b wrap, 4c labor invoices, 4d recap). Safe on LIVE: everything rolls back.
-- Apply the 4b/4c/4d migrations first. Fictional accounts: Taylor (Coastline admin), Riley (Brightline admin), Avery (planner).
-- Expected (Dec 6, 2026): taylor_todo_bill=1 billable=1 rate=65.00 bill_hours=6.00 inv_total=445.00 lines=2 billable_after=0 no_double=true
--   riley_sees=1 riley_todo_pay=1 riley_sees_rates=0 status=paid avery_sees=0 avery_no_recap=true taylor_paid_notif=1
--   taylor_recap quote=null taylor_no_wrap=true riley_recap quote=3000.00 remember_on_riverside=1 damaged_needs_note=true wrapped=2
begin;
do $t$
declare riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d'; taylor uuid := 'f1c33176-961b-49cc-952e-0c72a920525b';
  avery uuid := (select id from public.profiles where email = 'planner.avery@example.com');
  coast uuid := '19d5b5f5-3759-4e5d-840a-81a2189b171f'; mixer uuid := '275212cc-c09b-4d57-8811-5f5118ac0c42'; river uuid := 'c814d57d-5e2c-4eef-93aa-85d6b54bc2d5';
  pos text; oid uuid; n int; tot numeric; iid uuid; st text; out text := ''; ok boolean; l1 uuid; l2 uuid; rc record;
begin
  select r.position, o.id into pos, oid from public.worked_hours w join public.offers o on o.id = w.offer_id join public.staffing_requests r on r.id = o.request_id
    where o.event_id = mixer and w.status = 'approved' limit 1;
  perform set_config('role', 'authenticated', true);
  -- 4c as Taylor (Coastline admin)
  perform set_config('request.jwt.claims', json_build_object('sub', taylor, 'role', 'authenticated')::text, true);
  select count(*) into n from public.action_items() where kind = 'labor_bill'; out := out || 'taylor_todo_bill=' || n;
  perform public.set_bill_rate(coast, upper(pos), 65, 5);
  select count(*), max(rate)::text into n, st from public.labor_billable(mixer); out := out || ' billable=' || n || ' rate=' || st;
  select bill_hours::text into st from public.labor_billable(mixer) limit 1; out := out || ' bill_hours=' || st;
  iid := public.create_labor_invoice(mixer, coast, jsonb_build_array(jsonb_build_object('offer_id', oid, 'rate', 70), jsonb_build_object('offer_id', oid, 'rate', 70)),
    jsonb_build_array(jsonb_build_object('label', 'Parking', 'amount', 25)), 'QA', null);
  select total, jsonb_array_length(lines) into tot, n from public.labor_invoices where id = iid; out := out || ' | inv_total=' || tot || ' lines=' || n;
  select count(*) into n from public.labor_billable(mixer); out := out || ' billable_after=' || n;
  ok := false; begin perform public.create_labor_invoice(mixer, coast, jsonb_build_array(jsonb_build_object('offer_id', oid, 'rate', 70)), null, null, null); exception when others then ok := true; end; out := out || ' no_double=' || ok;
  -- production side
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select count(*) into n from public.labor_invoices where id = iid; out := out || ' | riley_sees=' || n;
  select count(*) into n from public.action_items() where kind = 'labor_invoice_pay'; out := out || ' riley_todo_pay=' || n;
  select count(*) into n from public.labor_bill_rates where labor_org = coast; out := out || ' riley_sees_rates=' || n;
  perform public.set_labor_invoice(iid, 'paid', 'ACH');
  select status into st from public.labor_invoices where id = iid; out := out || ' status=' || st;
  -- planner
  perform set_config('request.jwt.claims', json_build_object('sub', avery, 'role', 'authenticated')::text, true);
  select count(*) into n from public.labor_invoices where id = iid; out := out || ' | avery_sees=' || n;
  ok := false; begin perform * from public.show_recap(mixer); exception when others then ok := true; end; out := out || ' avery_no_recap=' || ok;
  -- Taylor told it's paid
  perform set_config('request.jwt.claims', json_build_object('sub', taylor, 'role', 'authenticated')::text, true);
  select count(*) into n from public.notifications where user_id = taylor and kind = 'labor_invoice_paid'; out := out || ' | taylor_paid_notif=' || n;
  select * into rc from public.show_recap(mixer); out := out || ' taylor_recap crew=' || rc.crew_people || ' hrs=' || rc.hours_approved || ' inv=' || rc.labor_invoiced || ' quote=' || coalesce(rc.quote_total::text, 'null');
  ok := false; begin perform public.wrap_gear(river, '[]'::jsonb); exception when others then ok := true; end; out := out || ' taylor_no_wrap=' || ok;
  -- 4d + 4b as Riley
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select * into rc from public.show_recap(mixer); out := out || ' | riley_recap crew=' || rc.crew_people || ' hrs=' || rc.hours_approved || ' waiting=' || rc.hours_waiting || ' inv=' || rc.labor_invoiced || ' quote=' || coalesce(rc.quote_total::text, 'null');
  perform public.save_show_note(mixer, 'Good load-in', 'Need 2 more stagehands at strike', 'Dock B closes at 6pm', true);
  select count(*) into n from public.remember_notes(river); out := out || ' remember_on_riverside=' || n;
  select id into l1 from public.gear_lines where event_id = river order by id limit 1;
  select id into l2 from public.gear_lines where event_id = river order by id offset 1 limit 1;
  ok := false; begin perform public.wrap_gear(river, jsonb_build_array(jsonb_build_object('line', l1, 'status', 'damaged'))); exception when others then ok := true; end; out := out || ' damaged_needs_note=' || ok;
  n := public.wrap_gear(river, jsonb_build_array(jsonb_build_object('line', l1, 'status', 'returned'), jsonb_build_object('line', l2, 'status', 'damaged', 'note', 'Bent leg')));
  select string_agg(status, ',' order by id) into st from public.gear_lines where id in (l1, l2); out := out || ' wrapped=' || n || ' ' || st;
  select * into rc from public.show_recap(river); out := out || ' river_damaged=' || rc.gear_damaged || ' items=' || coalesce(rc.damaged_items, '');
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
