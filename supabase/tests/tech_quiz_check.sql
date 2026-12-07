-- Tech quiz check. Safe on LIVE: everything rolls back. Apply 20261207090000_tech_quiz.sql first.
-- Expected: quizzes=7 a1_questions=10 options_shuffled_have_index=true a1=10/10/true again_blocked=true
--   a2=0/10/false retry_blocked=true cant_read_bank=true cant_see_answers=true riley_sees_verified=1 anon_blocked=true
do $t$
declare jordan uuid := (select id from public.profiles where email = 'tech.jordan@example.com');
  riley uuid := '3331dc15-6ff7-4661-a12e-87f9aa599a3d';
  a1 uuid := (select id from public.av_positions where acronym = 'A1' and active);
  a2 uuid := (select id from public.av_positions where acronym = 'A2' and active);
  n int; out text := ''; ok boolean; good jsonb; r record;
begin
  select jsonb_object_agg(id::text, answer) into good from public.quiz_questions where position_id = a1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', jordan, 'role', 'authenticated')::text, true);
  select count(*) into n from public.quiz_overview(); out := 'quizzes=' || n;
  select count(*) into n from public.quiz_start(a1); out := out || ' a1_questions=' || n;
  select bool_and(jsonb_array_length(options) = 4 and options->0 ? 'i' and not options->0 ? 'answer') into ok from public.quiz_start(a1); out := out || ' options_shuffled_have_index=' || ok;
  select * into r from public.quiz_submit(a1, good); out := out || ' a1=' || r.score || '/' || r.total || '/' || r.passed;
  ok := false; begin perform public.quiz_start(a1); exception when others then ok := true; end; out := out || ' again_blocked=' || ok;
  select * into r from public.quiz_submit(a2, '{}'::jsonb); out := out || ' a2=' || r.score || '/' || r.total || '/' || r.passed;
  ok := false; begin perform public.quiz_start(a2); exception when others then ok := sqlerrm like 'You can try this quiz again after%'; end; out := out || ' retry_blocked=' || ok;
  ok := false; begin perform public.quiz_bank(); exception when others then ok := true; end; out := out || ' cant_read_bank=' || ok;
  ok := false; begin select count(*) into n from public.quiz_questions; exception when others then ok := true; end; out := out || ' cant_see_answers=' || ok;
  perform set_config('request.jwt.claims', json_build_object('sub', riley, 'role', 'authenticated')::text, true);
  select count(*) into n from public.tech_verifications where user_id = jordan; out := out || ' riley_sees_verified=' || n;
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  ok := false; begin perform public.quiz_overview(); exception when others then ok := true; end; out := out || ' anon_blocked=' || ok;
  raise exception 'TESTRESULT %', out;
end $t$;
