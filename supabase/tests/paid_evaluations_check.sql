-- Paid evaluations check. Safe on LIVE: everything rolls back. Apply 20261207110000_paid_evaluations.sql first.
-- Expected: labor_blocked=true offers=1 needs_quiz=true requested=true dup_blocked=true riley_sees=1:Jordan Reyes casey_sees=0
--   pass_unscheduled_blocked=true scheduled=scheduled paid=true passed=passed evaluated=1 overview=Brightline Productions/passed again_blocked=true jordan_told>=3
do $t$
declare jordan uuid := (select id from public.profiles where email = 'tech.jordan@example.com');
  riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d';
  taylor uuid := (select id from public.profiles where email = 'labor.taylor@example.com');
  casey uuid := (select id from public.profiles where email = 'outsider.casey@example.com');
  bl uuid := 'b6d25ddb-dc2f-46c3-92ff-b5e2f48a2a5a';
  coast uuid := (select org_id from public.memberships where user_id = (select id from public.profiles where email = 'labor.taylor@example.com') limit 1);
  a1 uuid := (select id from public.av_positions where acronym = 'A1' and active);
  v1 uuid := (select id from public.av_positions where acronym = 'V1' and active);
  rid uuid; n int; out text := ''; ok boolean; st text;
begin
  insert into public.tech_verifications (user_id, position_id) values (jordan, a1) on conflict do nothing;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', taylor, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.set_evaluation_offer(coast, a1, 50, null, null, true); exception when others then ok := true; end; out := 'labor_blocked=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  perform public.set_evaluation_offer(bl, a1, 75, 'Brightline shop, Chicago', 'Bring your own headphones', true);
  perform public.set_evaluation_offer(bl, v1, 90, null, null, true);
  perform set_config('request.jwt.claims', json_build_object('sub', jordan, 'role', 'authenticated')::text, true);
  select count(*) into n from public.evaluation_offer_list(a1); out := out || ' offers=' || n;
  ok := false; begin perform public.request_evaluation(bl, v1, null); exception when others then ok := sqlerrm like 'Pass the online quiz%'; end; out := out || ' needs_quiz=' || ok;
  rid := public.request_evaluation(bl, a1, 'Weekdays work best'); out := out || ' requested=' || (rid is not null);
  ok := false; begin perform public.request_evaluation(bl, a1, null); exception when others then ok := true; end; out := out || ' dup_blocked=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select count(*) || ':' || max(tech_name) into st from public.org_evaluations(bl); out := out || ' riley_sees=' || st;
  perform set_config('request.jwt.claims', json_build_object('sub', casey, 'role', 'authenticated')::text, true);
  select count(*) into n from public.evaluation_requests; out := out || ' casey_sees=' || n;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.update_evaluation(rid, 'pass', null, null, null); exception when others then ok := true; end; out := out || ' pass_unscheduled_blocked=' || ok;
  perform public.update_evaluation(rid, 'schedule', now() + interval '3 days', 'Brightline shop', 'See you there');
  select status into st from public.evaluation_requests where id = rid; out := out || ' scheduled=' || st;
  perform public.update_evaluation(rid, 'paid', null, null, null);
  select paid::text into st from public.evaluation_requests where id = rid; out := out || ' paid=' || st;
  perform public.update_evaluation(rid, 'pass', null, null, 'Solid gain staging');
  select status into st from public.evaluation_requests where id = rid; out := out || ' passed=' || st;
  perform set_config('request.jwt.claims', json_build_object('sub', jordan, 'role', 'authenticated')::text, true);
  select count(*) into n from public.tech_evaluations where user_id = jordan; out := out || ' evaluated=' || n;
  select evaluated_by || '/' || eval_status into st from public.quiz_overview() where acronym = 'A1'; out := out || ' overview=' || coalesce(st, 'NONE');
  ok := false; begin perform public.request_evaluation(bl, a1, null); exception when others then ok := true; end; out := out || ' again_blocked=' || ok;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.notifications where user_id = jordan and kind = 'evaluation'; out := out || ' jordan_told=' || n;
  raise exception 'TESTRESULT %', out;
end $t$;
