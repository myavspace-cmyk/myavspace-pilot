-- Phase 3 check: rental requests, run against LIVE safely because it rolls everything back.
-- Apply 20261206060000_phase3_rental_requests.sql first. Uses the fictional pilot accounts: Riley (Brightline, renter),
-- Casey (made a Northlight admin only inside this transaction, as the rental company) and Taylor (labor, should see nothing).
-- Ends with RAISE 'TESTRESULT ...' so the whole transaction rolls back; read the values in the error message.
-- Expected (Dec 6, 2026): vendors_has_northlight=1, offers=1, taylor_sees=0, casey_sees_req=1, casey_cant_accept=true,
-- riley_sees_offer=quoted, riley_cant_quote=true, after_accept short=0, final=done/returned, riley_notifs=3, cancel=closed/withdrawn.
begin;
do $t$
declare riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d'; casey uuid := 'bda921d4-8917-475e-a5bb-96002c8b9ef4'; taylor uuid := 'f1c33176-961b-49cc-952e-0c72a920525b';
  bl uuid := 'b6d25ddb-dc2f-46c3-92ff-b5e2f48a2a5a'; nl uuid := '39858edf-d1fd-4c75-a3fe-c39bbd19f176'; ev uuid := 'c814d57d-5e2c-4eef-93aa-85d6b54bc2d5';
  x uuid; xname text; short0 int; short1 int; avail0 int; avail1 int; n int; rid uuid; oid uuid; st text; out text := ''; ok boolean;
begin
  insert into public.memberships (org_id, user_id, role) values (nl, casey, 'admin');
  perform set_config('role', 'authenticated', true);
  -- Casey (Northlight admin) opts in
  perform set_config('request.jwt.claims', json_build_object('sub', casey, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', casey::text, true);
  perform public.set_org_rentals(nl, true, 'Audio, LED, staging. Chicago.');
  -- Riley rents
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', riley::text, true);
  select count(*) into n from public.rental_vendors(bl) where org_id = nl; out := out || 'vendors_has_northlight=' || n;
  select item_id, item_name, short, available into x, xname, short0, avail0 from public.gear_availability(ev) order by short desc limit 1;
  out := out || ' | item=' || xname || ' short0=' || short0 || ' avail0=' || avail0;
  rid := public.create_rental_request(ev, jsonb_build_array(jsonb_build_object('item_id', x, 'qty', greatest(short0, 2)), jsonb_build_object('label', 'Extra 50ft XLR', 'qty', 10)), array[nl, bl], 'Load-in dock B');
  select count(*) into n from public.rental_offers where request_id = rid; out := out || ' | offers=' || n;
  select count(*) into n from public.rental_request_lines where request_id = rid; out := out || ' lines=' || n;
  -- Taylor (labor) sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', taylor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', taylor::text, true);
  select count(*) into n from public.rental_requests where id = rid; out := out || ' | taylor_sees=' || n;
  -- Casey answers
  perform set_config('request.jwt.claims', json_build_object('sub', casey, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', casey::text, true);
  select count(*) into n from public.rental_requests where id = rid; out := out || ' | casey_sees_req=' || n;
  select count(*) into n from public.rental_request_lines where request_id = rid; out := out || ' casey_lines=' || n;
  select id into oid from public.rental_offers where request_id = rid;
  select count(*) into n from public.action_items() where kind = 'rental_answer'; out := out || ' casey_todo_answer=' || n;
  select count(*) into n from public.notifications where user_id = casey and kind = 'rental_new'; out := out || ' casey_notif_new=' || n;
  ok := false; begin perform public.accept_rental_offer(oid); exception when others then ok := true; end; out := out || ' casey_cant_accept=' || ok;
  perform public.respond_rental_offer(oid, 850, 'Includes delivery', false, null);
  -- Riley accepts
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', riley::text, true);
  select status into st from public.rental_offers where id = oid; out := out || ' | riley_sees_offer=' || st;
  select count(*) into n from public.action_items() where kind = 'rental_compare'; out := out || ' riley_todo_compare=' || n;
  select count(*) into n from public.orgs where id = nl; out := out || ' riley_sees_vendor_name=' || n;
  ok := false; begin perform public.respond_rental_offer(oid, 1, 'x', false, null); exception when others then ok := true; end; out := out || ' riley_cant_quote=' || ok;
  perform public.accept_rental_offer(oid);
  select short, available into short1, avail1 from public.gear_availability(ev) where item_id = x; out := out || ' | after_accept short=' || short1 || ' avail=' || avail1;
  select count(*) into n from public.warehouse_shortages(bl) where item_id = x and event_id = ev; out := out || ' shortages_row=' || n;
  -- Casey delivers and gets it back
  perform set_config('request.jwt.claims', json_build_object('sub', casey, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', casey::text, true);
  select count(*) into n from public.notifications where user_id = casey and kind = 'rental_accepted'; out := out || ' | casey_notif_accepted=' || n;
  perform public.mark_rental_delivered(oid); perform public.mark_rental_returned(oid);
  select r.status || '/' || o.status into st from public.rental_requests r join public.rental_offers o on o.request_id = r.id where r.id = rid; out := out || ' final=' || st;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', riley::text, true);
  select count(*) into n from public.notifications where user_id = riley and kind in ('rental_quoted','rental_delivered','rental_returned'); out := out || ' riley_notifs=' || n;
  -- cancel path on a second request
  rid := public.create_rental_request(ev, jsonb_build_array(jsonb_build_object('label', 'Spare clear-com beltpack', 'qty', 4)), array[nl], null);
  perform public.cancel_rental_request(rid);
  select r.status || '/' || o.status into st from public.rental_requests r join public.rental_offers o on o.request_id = r.id where r.id = rid; out := out || ' | cancel=' || st;
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
