-- Gear quiz check. Safe on LIVE: everything rolls back. Apply 20261207130000_gear_quiz.sql first.
-- Expected (Dec 7, 2026): positions_with_gear=7 a1_items=8 gav_questions=6 gav=6/6/true resubmit_blocked=true again_blocked=true
--   answers_hidden=true tech_not_admin=true riley_sees_canrun=1 riley_sees_badge=1 riley_cant_edit=true admin_bank=27 bad_url_blocked=true
begin;
do $t$
declare jordan uuid := (select id from public.profiles where email = 'tech.jordan@example.com');
  riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d';
  jamie uuid := (select id from public.profiles where email = 'admin.jamie@example.com');
  a1 uuid := (select id from public.av_positions where acronym = 'A1' and active);
  gav uuid := (select id from public.av_positions where acronym = 'GAV' and active);
  sid uuid; qids uuid[]; good jsonb; n int; out text := ''; ok boolean; r record; g uuid; gid uuid;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', jordan, 'role', 'authenticated')::text, true);
  select count(*) into n from public.gear_status(); out := 'positions_with_gear=' || n;
  select count(*) into n from public.gear_list(a1); out := out || ' a1_items=' || n;
  select id into g from public.gear_list(a1) limit 1;
  perform public.set_can_run(g, true);
  select count(*) into n from public.gear_quiz_start(gav); out := out || ' gav_questions=' || n;
  select id, question_ids into sid, qids from public.gear_quiz_sessions where user_id = jordan order by created_at desc limit 1;
  perform set_config('role', 'postgres', true);
  select jsonb_object_agg(q.id::text, q.answer) into good from public.gear_questions q where q.id = any(qids);
  perform set_config('role', 'authenticated', true);
  select * into r from public.gear_quiz_submit(sid, good); out := out || ' gav=' || r.score || '/' || r.total || '/' || r.passed;
  ok := false; begin perform public.gear_quiz_submit(sid, good); exception when others then ok := true; end; out := out || ' resubmit_blocked=' || ok;
  ok := false; begin perform public.gear_quiz_start(gav); exception when others then ok := true; end; out := out || ' again_blocked=' || ok;
  ok := false; begin select count(*) into n from public.gear_questions; exception when others then ok := true; end; out := out || ' answers_hidden=' || ok;
  ok := false; begin perform public.admin_gear_bank(); exception when others then ok := true; end; out := out || ' tech_not_admin=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select count(*) into n from public.user_gear where user_id = jordan; out := out || ' riley_sees_canrun=' || n;
  select count(*) into n from public.tech_gear_verifications where user_id = jordan; out := out || ' riley_sees_badge=' || n;
  ok := false; begin perform public.admin_save_gear(null, array[a1], 'X', 'Y', 'Z', null, null, null, null, true); exception when others then ok := true; end; out := out || ' riley_cant_edit=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', jamie, 'role', 'authenticated')::text, true);
  gid := public.admin_save_gear(null, array[a1], 'DiGiCo', 'SD12', 'Mixing console', 'Test', null, 'https://digico.biz', null, true);
  perform public.admin_save_gear_question(null, gid, 'What is a DiGiCo SD12?', array['A digital mixing console','A projector', ''], 0, true);
  select count(*) into n from public.admin_gear_bank(); out := out || ' admin_bank=' || n;
  ok := false; begin perform public.admin_save_gear(null, array[a1], 'X', 'Y', 'Z', null, null, 'ftp://bad', null, true); exception when others then ok := true; end; out := out || ' bad_url_blocked=' || ok;
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
