-- Quiz Management check. Safe on LIVE: everything rolls back. Apply 20261207150000_quiz_management.sql first.
-- Expected (Dec 7, 2026): tech_quizzes=7 a1_drawn=10 versions_hidden=true tech_not_admin=true a1=10/10/true review_correct=10 company_blocked=true
--   all_positions=260 gs_before=none one_option_blocked=true order_after_move=true_false,multiple_choice published_v=1 sam_sees=8
-- A second run (see the Dec 7 session) also checked: has_changes=true v=2 too_few_blocked=true sam_v1=2/2/true recorded_version=1
--   hidden_after_unpublish=true badge_kept=1 pass_needs_checks=true pass_after_checks=ok
begin;
do $t$
declare jordan uuid := (select id from public.profiles where email = 'tech.jordan@example.com');
  sam uuid := (select id from public.profiles where email = 'tech.sam@example.com');
  riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d';
  jamie uuid := (select id from public.profiles where email = 'admin.jamie@example.com');
  a1 uuid := (select id from public.av_positions where acronym = 'A1' and active);
  gs uuid := (select id from public.av_positions where acronym = 'GS Tech' and active);
  n int; out text := ''; tmp text; ok boolean; sid uuid; good jsonb; r record; q1 uuid; q2 uuid; v int;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', jordan, 'role', 'authenticated')::text, true);
  select count(*) into n from public.quiz_overview(); out := 'tech_quizzes=' || n;
  select count(*) into n from public.quiz_start(a1); out := out || ' a1_drawn=' || n;
  select id into sid from public.quiz_sessions where user_id = jordan order by created_at desc limit 1;
  ok := false; begin select count(*) into n from public.quiz_versions; exception when others then ok := true; end; out := out || ' versions_hidden=' || ok;
  ok := false; begin perform public.admin_quiz_list(); exception when others then ok := true; end; out := out || ' tech_not_admin=' || ok;
  perform set_config('role', 'postgres', true);
  select jsonb_object_agg(e ->> 'id', (e ->> 'answer')::int) into good from public.quiz_versions v, jsonb_array_elements(v.snapshot -> 'questions') e where v.position_id = a1 and v.version = 1;
  perform set_config('role', 'authenticated', true);
  select * into r from public.quiz_submit_session(sid, good); out := out || ' a1=' || r.score || '/' || r.total || '/' || r.passed;
  select count(*) into n from public.quiz_session_review(sid, good) where correct; out := out || ' review_correct=' || n;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.admin_question_save(null, gs, 'true_false', 'Riley trying to edit', null, 0, null, null, false, true); exception when others then ok := true; end; out := out || ' company_blocked=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', jamie, 'role', 'authenticated')::text, true);
  select count(*) into n from public.admin_quiz_list(); out := out || ' all_positions=' || n;
  select status into tmp from public.admin_quiz_list() where position_id = gs; out := out || ' gs_before=' || tmp;
  perform public.admin_quiz_settings(gs, 2, 80, 12, 'General session tech basics');
  q1 := public.admin_question_save(null, gs, 'multiple_choice', 'What does a GS tech run?', array['The general session room','The coffee', ''], 0, 'GS = general session', null, false, true);
  q2 := public.admin_question_save(null, gs, 'true_false', 'Confidence monitors face the presenter.', null, 0, 'They face the stage.', null, false, true);
  ok := false; begin perform public.admin_question_save(null, gs, 'multiple_choice', 'Only one answer?', array['A'], 0, null, null, false, true); exception when others then ok := true; end; out := out || ' one_option_blocked=' || ok;
  perform public.admin_move('question', q2, -1);
  select string_agg(x ->> 'qtype', ',') into tmp from (select jsonb_array_elements(public.admin_quiz_get(gs) -> 'questions') x) z; out := out || ' order_after_move=' || tmp;
  v := public.admin_quiz_status(gs, 'publish'); out := out || ' published_v=' || v;
  perform set_config('request.jwt.claims', json_build_object('sub', sam, 'role', 'authenticated')::text, true);
  select count(*) into n from public.quiz_overview(); out := out || ' sam_sees=' || n;
  raise exception 'TESTRESULT %', out;
end $t$;
rollback;
