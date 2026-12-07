-- Quiz Management (Kevin, Dec 7). MyAVSpace admins run the Skills Quiz system from the app:
-- a quiz for any position, question bank (multiple choice / true-false, explanations, images, order),
-- settings (questions per attempt, pass %, retry wait), draft / publish / unpublish / archive with locked
-- version snapshots, preview, study materials (sections + images, PDFs, video), results and history,
-- and hands-on evaluation requirements (a checklist companies tick; a pass needs every required item).
-- Only platform admins (is_pilot_admin) can change anything: every write is an admin-checked function,
-- and the answer-bearing tables have no grants at all. Past attempts and earned badges are untouched.

-- ---------- question bank: new columns ----------
alter table public.quiz_questions
  add column if not exists qtype text not null default 'multiple_choice' check (qtype in ('multiple_choice','true_false')),
  add column if not exists explanation text,
  add column if not exists image_path text,
  add column if not exists removed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- ---------- one quiz per position ----------
create table public.quizzes (
  position_id uuid primary key references public.av_positions(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','published','unpublished','archived')),
  per_attempt int not null default 10 check (per_attempt between 1 and 50),
  pass_pct int not null default 80 check (pass_pct between 50 and 100),
  retry_hours int not null default 24 check (retry_hours between 0 and 720),
  intro text,
  current_version int,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create table public.quiz_versions (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.av_positions(id) on delete cascade,
  version int not null,
  snapshot jsonb not null,          -- {"settings":{per_attempt,pass_pct,retry_hours}, "questions":[{id,qtype,prompt,options,answer,explanation,image_path}]}
  published_at timestamptz not null default now(),
  published_by uuid references auth.users(id) on delete set null,
  unique (position_id, version)
);
create table public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  version_id uuid not null references public.quiz_versions(id) on delete cascade,
  question_ids uuid[] not null,
  created_at timestamptz not null default now(), finished_at timestamptz,
  score int, total int, passed boolean
);
create index quiz_sessions_user on public.quiz_sessions (user_id, position_id, created_at desc);
alter table public.quiz_attempts add column if not exists version int, add column if not exists session_id uuid references public.quiz_sessions(id) on delete set null;

-- ---------- study materials ----------
create table public.study_sections (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.av_positions(id) on delete cascade,
  sort int not null default 0,
  title text not null check (length(trim(title)) between 1 and 160),
  body text, tip text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index study_sections_position on public.study_sections (position_id, sort);
create table public.study_media (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.av_positions(id) on delete cascade,
  section_id uuid references public.study_sections(id) on delete set null,
  kind text not null check (kind in ('image','pdf','video','video_link','link')),
  title text,
  path text, url text,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  check ((kind in ('video_link','link') and url ~* '^https?://') or (kind in ('image','pdf','video') and path is not null))
);
create index study_media_position on public.study_media (position_id, sort);

-- ---------- hands-on evaluation requirements ----------
create table public.evaluation_requirements (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.av_positions(id) on delete cascade,
  sort int not null default 0,
  text text not null check (length(trim(text)) between 3 and 400),
  required boolean not null default true,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index evaluation_requirements_position on public.evaluation_requirements (position_id, sort) where removed_at is null;
create table public.evaluation_checks (
  request_id uuid not null references public.evaluation_requests(id) on delete cascade,
  requirement_id uuid not null references public.evaluation_requirements(id) on delete cascade,
  checked boolean not null default false,
  checked_by uuid references auth.users(id) on delete set null,
  checked_at timestamptz not null default now(),
  primary key (request_id, requirement_id)
);

-- ---------- access ----------
alter table public.quizzes enable row level security;
alter table public.quiz_versions enable row level security;       -- holds answers: no policies, no grants
alter table public.quiz_sessions enable row level security;
alter table public.study_sections enable row level security;
alter table public.study_media enable row level security;
alter table public.evaluation_requirements enable row level security;
alter table public.evaluation_checks enable row level security;
create policy quizzes_select on public.quizzes for select to authenticated using (status = 'published' or public.is_pilot_admin());
create policy quiz_sessions_select on public.quiz_sessions for select to authenticated using (user_id = (select auth.uid()) or public.is_pilot_admin());
create policy study_sections_select on public.study_sections for select to authenticated
  using (public.is_pilot_admin() or exists (select 1 from public.quizzes q where q.position_id = study_sections.position_id and q.status = 'published'));
create policy study_media_select on public.study_media for select to authenticated
  using (public.is_pilot_admin() or exists (select 1 from public.quizzes q where q.position_id = study_media.position_id and q.status = 'published'));
create policy evaluation_requirements_select on public.evaluation_requirements for select to authenticated using (removed_at is null or public.is_pilot_admin());
create policy evaluation_checks_select on public.evaluation_checks for select to authenticated
  using (exists (select 1 from public.evaluation_requests r where r.id = evaluation_checks.request_id
    and (r.user_id = (select auth.uid()) or public.is_member(r.org_id) or public.is_pilot_admin())));
revoke all on public.quizzes, public.quiz_versions, public.quiz_sessions, public.study_sections, public.study_media,
  public.evaluation_requirements, public.evaluation_checks from anon, authenticated, public;
grant select on public.quizzes, public.quiz_sessions, public.study_sections, public.study_media, public.evaluation_requirements, public.evaluation_checks to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quiz-media', 'quiz-media', true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','application/pdf','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;
create policy quiz_media_insert on storage.objects for insert to authenticated with check (bucket_id = 'quiz-media' and public.is_pilot_admin());
create policy quiz_media_update on storage.objects for update to authenticated using (bucket_id = 'quiz-media' and public.is_pilot_admin());
create policy quiz_media_delete on storage.objects for delete to authenticated using (bucket_id = 'quiz-media' and public.is_pilot_admin());

-- ---------- helpers ----------
create or replace function public.quiz_bank_snapshot(p_position uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', (select jsonb_build_object('per_attempt', q.per_attempt, 'pass_pct', q.pass_pct, 'retry_hours', q.retry_hours) from public.quizzes q where q.position_id = p_position),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'qtype', x.qtype, 'prompt', x.prompt, 'options', to_jsonb(x.options), 'answer', x.answer,
        'explanation', x.explanation, 'image_path', x.image_path) order by x.sort, x.created_at)
      from public.quiz_questions x where x.position_id = p_position and x.active and x.removed_at is null), '[]'::jsonb));
$$;
revoke all on function public.quiz_bank_snapshot(uuid) from public, anon, authenticated;

create or replace function public.quiz_live_version(p_position uuid) returns public.quiz_versions
language sql stable security definer set search_path = '' as $$
  select v.* from public.quizzes q join public.quiz_versions v on v.position_id = q.position_id and v.version = q.current_version
  where q.position_id = p_position and q.status = 'published';
$$;
revoke all on function public.quiz_live_version(uuid) from public, anon, authenticated;

-- Existing 7 quizzes become published version 1, with today's rules.
insert into public.quizzes (position_id, status, current_version)
select distinct position_id, 'published', 1 from public.quiz_questions on conflict do nothing;
insert into public.quiz_versions (position_id, version, snapshot)
select q.position_id, 1, public.quiz_bank_snapshot(q.position_id) from public.quizzes q on conflict do nothing;
update public.quiz_attempts set version = 1 where version is null;

-- ---------- tech side (replaces the first quiz functions; same names for the app) ----------
drop function if exists public.quiz_check_can_take(uuid);
create or replace function public.quiz_check_can_take(p_position uuid) returns public.quiz_versions
language plpgsql stable security definer set search_path = '' as $$
declare v public.quiz_versions; v_last public.quiz_attempts; v_retry int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into v from public.quiz_live_version(p_position);
  if v.id is null then raise exception 'There''s no quiz for that position right now'; end if;
  if exists (select 1 from public.tech_verifications where user_id = auth.uid() and position_id = p_position) then
    raise exception 'You already passed this one'; end if;
  v_retry := coalesce((v.snapshot -> 'settings' ->> 'retry_hours')::int, 24);
  select * into v_last from public.quiz_attempts where user_id = auth.uid() and position_id = p_position order by created_at desc limit 1;
  if found and not v_last.passed and v_last.created_at > now() - make_interval(hours => v_retry) then
    raise exception 'You can try this quiz again after %', to_char((v_last.created_at + make_interval(hours => v_retry)) at time zone 'America/New_York', 'Mon DD at HH12:MI AM') || ' ET'; end if;
  return v;
end $$;

drop function if exists public.quiz_start(uuid);
create or replace function public.quiz_start(p_position uuid)
returns table (session_id uuid, id uuid, prompt text, options jsonb, qtype text, image_path text)
language plpgsql security definer set search_path = '' as $$
declare v public.quiz_versions; v_n int; v_ids uuid[]; v_sid uuid;
begin
  v := public.quiz_check_can_take(p_position);
  v_n := coalesce((v.snapshot -> 'settings' ->> 'per_attempt')::int, 10);
  select array_agg(x.qid) into v_ids from (select (e ->> 'id')::uuid as qid from jsonb_array_elements(v.snapshot -> 'questions') e order by random() limit v_n) x;
  if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'This quiz has no questions yet'; end if;
  insert into public.quiz_sessions (user_id, position_id, version_id, question_ids) values (auth.uid(), p_position, v.id, v_ids) returning quiz_sessions.id into v_sid;
  return query
    select v_sid, (e ->> 'id')::uuid, e ->> 'prompt',
      (select jsonb_agg(jsonb_build_object('i', o.n - 1, 't', o.t) order by case when e ->> 'qtype' = 'true_false' then o.n else random() end)
         from jsonb_array_elements_text(e -> 'options') with ordinality as o(t, n)),
      e ->> 'qtype', e ->> 'image_path'
    from jsonb_array_elements(v.snapshot -> 'questions') e
    where (e ->> 'id')::uuid = any(v_ids) order by random();
end $$;

create or replace function public.quiz_submit_session(p_session uuid, p_answers jsonb)
returns table (score int, total int, passed boolean)
language plpgsql security definer set search_path = '' as $$
declare s public.quiz_sessions; v public.quiz_versions; v_score int; v_total int; v_pass boolean; v_pct int;
begin
  select * into s from public.quiz_sessions where quiz_sessions.id = p_session for update;
  if not found or s.user_id is distinct from auth.uid() then raise exception 'Quiz not found'; end if;
  if s.finished_at is not null then raise exception 'This quiz was already submitted'; end if;
  if s.created_at < now() - interval '3 hours' then raise exception 'This quiz timed out. Start it again.'; end if;
  if exists (select 1 from public.tech_verifications where user_id = auth.uid() and position_id = s.position_id) then raise exception 'You already passed this one'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'Bad answers'; end if;
  select * into v from public.quiz_versions where quiz_versions.id = s.version_id;
  v_pct := coalesce((v.snapshot -> 'settings' ->> 'pass_pct')::int, 80);
  v_total := array_length(s.question_ids, 1);
  select count(*)::int into v_score from jsonb_array_elements(v.snapshot -> 'questions') e
   where (e ->> 'id')::uuid = any(s.question_ids) and (p_answers ->> (e ->> 'id')) ~ '^\d$' and (p_answers ->> (e ->> 'id'))::int = (e ->> 'answer')::int;
  v_pass := v_score * 100 >= v_total * v_pct;
  update public.quiz_sessions set finished_at = now(), score = v_score, total = v_total, passed = v_pass where quiz_sessions.id = p_session;
  insert into public.quiz_attempts (user_id, position_id, score, total, passed, version, session_id)
  values (auth.uid(), s.position_id, v_score, v_total, v_pass, v.version, s.id);
  if v_pass then insert into public.tech_verifications (user_id, position_id) values (auth.uid(), s.position_id) on conflict do nothing; end if;
  return query select v_score, v_total, v_pass;
end $$;

-- Older app pages call quiz_submit(position, answers): grade their latest open session.
create or replace function public.quiz_submit(p_position uuid, p_answers jsonb)
returns table (score int, total int, passed boolean)
language plpgsql security definer set search_path = '' as $$
declare v_sid uuid;
begin
  select qs.id into v_sid from public.quiz_sessions qs where qs.user_id = auth.uid() and qs.position_id = p_position and qs.finished_at is null order by qs.created_at desc limit 1;
  if v_sid is null then raise exception 'Start the quiz first'; end if;
  return query select * from public.quiz_submit_session(v_sid, p_answers);
end $$;

-- After submitting: which questions were right, with the admin's explanations (never the right option itself).
create or replace function public.quiz_session_review(p_session uuid, p_answers jsonb)
returns table (n int, prompt text, correct boolean, explanation text)
language plpgsql stable security definer set search_path = '' as $$
declare s public.quiz_sessions; v public.quiz_versions;
begin
  select * into s from public.quiz_sessions where quiz_sessions.id = p_session;
  if not found or s.user_id is distinct from auth.uid() or s.finished_at is null then raise exception 'Quiz not found'; end if;
  select * into v from public.quiz_versions where quiz_versions.id = s.version_id;
  return query select (row_number() over (order by array_position(s.question_ids, (e ->> 'id')::uuid)))::int, e ->> 'prompt',
      coalesce((p_answers ->> (e ->> 'id')) ~ '^\d$' and (p_answers ->> (e ->> 'id'))::int = (e ->> 'answer')::int, false), e ->> 'explanation'
    from jsonb_array_elements(v.snapshot -> 'questions') e where (e ->> 'id')::uuid = any(s.question_ids)
    order by array_position(s.question_ids, (e ->> 'id')::uuid);
end $$;

drop function if exists public.quiz_overview();
create or replace function public.quiz_overview()
returns table (position_id uuid, acronym text, title text, department text, questions int,
  passed_at timestamptz, last_score int, last_total int, last_at timestamptz, next_try timestamptz,
  evaluated_at timestamptz, evaluated_by text, eval_status text, offers int, pass_pct int, intro text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.acronym, p.title, d.name,
    least(coalesce((ver.snapshot -> 'settings' ->> 'per_attempt')::int, 10), jsonb_array_length(ver.snapshot -> 'questions')),
    tv.verified_at, a.score, a.total, a.created_at,
    case when tv.verified_at is null and a.passed is false
      and a.created_at > now() - make_interval(hours => coalesce((ver.snapshot -> 'settings' ->> 'retry_hours')::int, 24))
      then a.created_at + make_interval(hours => coalesce((ver.snapshot -> 'settings' ->> 'retry_hours')::int, 24)) end,
    e.evaluated_at, (select o.name from public.orgs o where o.id = e.org_id),
    (select r.status from public.evaluation_requests r where r.user_id = auth.uid() and r.position_id = p.id order by r.created_at desc limit 1),
    (select count(*)::int from public.evaluation_offers eo where eo.position_id = p.id and eo.active),
    coalesce((ver.snapshot -> 'settings' ->> 'pass_pct')::int, 80), qz.intro
  from public.quizzes qz
  join public.quiz_versions ver on ver.position_id = qz.position_id and ver.version = qz.current_version
  join public.av_positions p on p.id = qz.position_id
  join public.av_departments d on d.id = p.department_id
  left join public.tech_verifications tv on tv.position_id = p.id and tv.user_id = auth.uid()
  left join public.tech_evaluations e on e.position_id = p.id and e.user_id = auth.uid()
  left join lateral (select x.score, x.total, x.passed, x.created_at from public.quiz_attempts x
    where x.user_id = auth.uid() and x.position_id = p.id order by x.created_at desc limit 1) a on true
  where auth.uid() is not null and qz.status = 'published'
  order by d.display_order, p.display_order, p.acronym;
$$;

-- Company admins tick the evaluation checklist; a pass needs every required item ticked.
create or replace function public.set_evaluation_check(p_request uuid, p_requirement uuid, p_checked boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.evaluation_requests;
begin
  select * into r from public.evaluation_requests where id = p_request;
  if not found or not public.is_org_admin(r.org_id) then raise exception 'Request not found'; end if;
  if r.status <> 'scheduled' then raise exception 'Tick the checklist during a scheduled evaluation'; end if;
  if not exists (select 1 from public.evaluation_requirements where id = p_requirement and position_id = r.position_id and removed_at is null) then raise exception 'Unknown requirement'; end if;
  insert into public.evaluation_checks (request_id, requirement_id, checked, checked_by, checked_at) values (p_request, p_requirement, coalesce(p_checked, false), auth.uid(), now())
  on conflict (request_id, requirement_id) do update set checked = excluded.checked, checked_by = excluded.checked_by, checked_at = now();
end $$;

create or replace function public.update_evaluation(p_id uuid, p_action text, p_when timestamptz, p_location text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.evaluation_requests; v_pos text; v_org text; v_title text; v_missing int;
begin
  select * into r from public.evaluation_requests where id = p_id for update;
  if not found or not public.is_org_admin(r.org_id) then raise exception 'Request not found'; end if;
  select acronym into v_pos from public.av_positions where id = r.position_id;
  select name into v_org from public.orgs where id = r.org_id;
  if p_action = 'schedule' then
    if r.status not in ('requested','scheduled') then raise exception 'This evaluation is already closed'; end if;
    if p_when is null or p_when < now() - interval '1 hour' then raise exception 'Pick a date and time that hasn''t passed'; end if;
    update public.evaluation_requests set status = 'scheduled', scheduled_at = p_when, location = nullif(left(trim(p_location), 200), ''),
      company_note = coalesce(nullif(left(trim(p_note), 600), ''), company_note), decided_by = auth.uid(), updated_at = now() where id = p_id;
    v_title := v_org || ' scheduled your ' || v_pos || ' evaluation: ' || to_char(p_when at time zone 'America/New_York', 'Dy Mon DD, HH12:MI AM') || ' ET';
  elsif p_action = 'decline' then
    if r.status <> 'requested' then raise exception 'Only new requests can be declined'; end if;
    update public.evaluation_requests set status = 'declined', company_note = nullif(left(trim(p_note), 600), ''), decided_by = auth.uid(), updated_at = now() where id = p_id;
    v_title := v_org || ' can''t do your ' || v_pos || ' evaluation';
  elsif p_action in ('paid','unpaid') then
    if r.status in ('declined','cancelled') then raise exception 'This evaluation is closed'; end if;
    update public.evaluation_requests set paid = (p_action = 'paid'), paid_at = case when p_action = 'paid' then now() end, updated_at = now() where id = p_id;
    if p_action = 'paid' then v_title := v_org || ' got your $' || to_char(r.fee, 'FM999990.00') || ' evaluation fee'; end if;
  elsif p_action in ('pass','fail') then
    if r.status <> 'scheduled' then raise exception 'Schedule the evaluation before recording a result'; end if;
    if p_action = 'pass' then
      select count(*) into v_missing from public.evaluation_requirements er
       where er.position_id = r.position_id and er.required and er.removed_at is null
         and not exists (select 1 from public.evaluation_checks c where c.request_id = r.id and c.requirement_id = er.id and c.checked);
      if v_missing > 0 then raise exception 'Tick every required checklist item before recording a pass (% left)', v_missing; end if;
    end if;
    update public.evaluation_requests set status = case when p_action = 'pass' then 'passed' else 'failed' end,
      company_note = coalesce(nullif(left(trim(p_note), 600), ''), company_note), decided_by = auth.uid(), updated_at = now() where id = p_id;
    if p_action = 'pass' then
      insert into public.tech_evaluations (user_id, position_id, org_id) values (r.user_id, r.position_id, r.org_id)
      on conflict (user_id, position_id) do update set org_id = excluded.org_id, evaluated_at = now();
      v_title := 'You passed your ' || v_pos || ' evaluation with ' || v_org;
    else
      v_title := 'Your ' || v_pos || ' evaluation with ' || v_org || ' wasn''t a pass this time';
    end if;
  else
    raise exception 'Unknown action';
  end if;
  if v_title is not null then
    insert into public.notifications (user_id, kind, title, link) values (r.user_id, 'evaluation', left(v_title, 240), '/quiz/' || r.position_id || '/evaluate');
  end if;
end $$;

-- ---------- MyAVSpace admin ----------
create or replace function public.admin_require() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage quizzes'; end if; end $$;

create or replace function public.admin_quiz_ensure(p_position uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from public.av_positions where id = p_position) then raise exception 'Unknown position'; end if;
  insert into public.quizzes (position_id, updated_by) values (p_position, auth.uid()) on conflict do nothing;
end $$;

-- Every position in the directory (new ones show up on their own), with its quiz status.
create or replace function public.admin_quiz_list()
returns table (position_id uuid, acronym text, title text, department text, active boolean, status text, questions int, per_attempt int, pass_pct int, retry_hours int,
  current_version int, has_changes boolean, sections int, requirements int, attempts int, verified int, evaluated int, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query select p.id, p.acronym, p.title, d.name, p.active, coalesce(q.status, 'none'),
    (select count(*)::int from public.quiz_questions x where x.position_id = p.id and x.active and x.removed_at is null),
    q.per_attempt, q.pass_pct, q.retry_hours, q.current_version,
    case when q.position_id is null or q.current_version is null then false
      else public.quiz_bank_snapshot(p.id) is distinct from (select v.snapshot from public.quiz_versions v where v.position_id = p.id and v.version = q.current_version) end,
    (select count(*)::int from public.study_sections s where s.position_id = p.id),
    (select count(*)::int from public.evaluation_requirements r where r.position_id = p.id and r.removed_at is null),
    (select count(*)::int from public.quiz_attempts a where a.position_id = p.id),
    (select count(*)::int from public.tech_verifications t where t.position_id = p.id),
    (select count(*)::int from public.tech_evaluations t where t.position_id = p.id),
    q.updated_at
  from public.av_positions p join public.av_departments d on d.id = p.department_id
  left join public.quizzes q on q.position_id = p.id
  order by d.display_order, p.display_order, p.title;
end $$;

-- One position's whole quiz, answers included.
create or replace function public.admin_quiz_get(p_position uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare out jsonb;
begin
  perform public.admin_require();
  select jsonb_build_object(
    'position', (select jsonb_build_object('id', p.id, 'acronym', p.acronym, 'title', p.title, 'department', d.name, 'active', p.active)
                 from public.av_positions p join public.av_departments d on d.id = p.department_id where p.id = p_position),
    'quiz', (select to_jsonb(q) from public.quizzes q where q.position_id = p_position),
    'has_changes', (select case when q.current_version is null then false else public.quiz_bank_snapshot(p_position) is distinct from
                      (select v.snapshot from public.quiz_versions v where v.position_id = p_position and v.version = q.current_version) end
                    from public.quizzes q where q.position_id = p_position),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'qtype', x.qtype, 'prompt', x.prompt, 'options', to_jsonb(x.options), 'answer', x.answer,
        'explanation', x.explanation, 'image_path', x.image_path, 'active', x.active, 'sort', x.sort) order by x.sort, x.created_at)
      from public.quiz_questions x where x.position_id = p_position and x.removed_at is null), '[]'::jsonb),
    'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort, s.created_at) from public.study_sections s where s.position_id = p_position), '[]'::jsonb),
    'media', coalesce((select jsonb_agg(to_jsonb(m) order by m.sort, m.created_at) from public.study_media m where m.position_id = p_position), '[]'::jsonb),
    'requirements', coalesce((select jsonb_agg(to_jsonb(r) order by r.sort, r.created_at) from public.evaluation_requirements r where r.position_id = p_position and r.removed_at is null), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'published_at', v.published_at, 'by', pr.full_name,
        'questions', jsonb_array_length(v.snapshot -> 'questions'), 'settings', v.snapshot -> 'settings') order by v.version desc)
      from public.quiz_versions v left join public.profiles pr on pr.id = v.published_by where v.position_id = p_position), '[]'::jsonb)
  ) into out;
  return out;
end $$;

create or replace function public.admin_quiz_settings(p_position uuid, p_per_attempt int, p_pass_pct int, p_retry_hours int, p_intro text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_quiz_ensure(p_position);
  if p_per_attempt is null or p_per_attempt not between 1 and 50 then raise exception 'Questions per attempt must be 1 to 50'; end if;
  if p_pass_pct is null or p_pass_pct not between 50 and 100 then raise exception 'Passing score must be 50%% to 100%%'; end if;
  if p_retry_hours is null or p_retry_hours not between 0 and 720 then raise exception 'Retry wait must be 0 to 720 hours'; end if;
  update public.quizzes set per_attempt = p_per_attempt, pass_pct = p_pass_pct, retry_hours = p_retry_hours,
    intro = nullif(left(trim(p_intro), 1500), ''), updated_at = now(), updated_by = auth.uid() where position_id = p_position;
end $$;

-- publish (locks a new version), unpublish, archive, restore
create or replace function public.admin_quiz_status(p_position uuid, p_action text) returns int
language plpgsql security definer set search_path = '' as $$
declare q public.quizzes; v_snap jsonb; v_n int; v_ver int;
begin
  perform public.admin_quiz_ensure(p_position);
  select * into q from public.quizzes where position_id = p_position for update;
  if p_action = 'publish' then
    v_snap := public.quiz_bank_snapshot(p_position);
    v_n := jsonb_array_length(v_snap -> 'questions');
    if v_n = 0 then raise exception 'Add questions before publishing'; end if;
    if v_n < q.per_attempt then raise exception 'This quiz asks % questions per attempt but has only % in the bank. Add questions or lower questions per attempt.', q.per_attempt, v_n; end if;
    if q.current_version is not null and v_snap = (select snapshot from public.quiz_versions where position_id = p_position and version = q.current_version) then
      update public.quizzes set status = 'published', updated_at = now(), updated_by = auth.uid() where position_id = p_position;
      return q.current_version;
    end if;
    v_ver := coalesce((select max(version) from public.quiz_versions where position_id = p_position), 0) + 1;
    insert into public.quiz_versions (position_id, version, snapshot, published_by) values (p_position, v_ver, v_snap, auth.uid());
    update public.quizzes set status = 'published', current_version = v_ver, updated_at = now(), updated_by = auth.uid() where position_id = p_position;
    return v_ver;
  elsif p_action = 'unpublish' then
    if q.status <> 'published' then raise exception 'Only a published quiz can be unpublished'; end if;
    update public.quizzes set status = 'unpublished', updated_at = now(), updated_by = auth.uid() where position_id = p_position;
  elsif p_action = 'archive' then
    update public.quizzes set status = 'archived', updated_at = now(), updated_by = auth.uid() where position_id = p_position;
  elsif p_action = 'restore' then
    if q.status <> 'archived' then raise exception 'Only an archived quiz can be restored'; end if;
    update public.quizzes set status = case when q.current_version is null then 'draft' else 'unpublished' end, updated_at = now(), updated_by = auth.uid() where position_id = p_position;
  else raise exception 'Unknown action'; end if;
  return q.current_version;
end $$;

create or replace function public.admin_question_save(p_id uuid, p_position uuid, p_qtype text, p_prompt text, p_options text[], p_answer int,
  p_explanation text, p_image_path text, p_clear_image boolean, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_opts text[]; v_pos uuid := p_position;
begin
  perform public.admin_require();
  if v_id is not null then select position_id into v_pos from public.quiz_questions where id = v_id and removed_at is null;
    if v_pos is null then raise exception 'Question not found'; end if; end if;
  perform public.admin_quiz_ensure(v_pos);
  if p_qtype not in ('multiple_choice','true_false') then raise exception 'Choose a question type'; end if;
  if length(trim(coalesce(p_prompt, ''))) < 5 then raise exception 'Write the question'; end if;
  if p_qtype = 'true_false' then v_opts := array['True','False'];
    if p_answer not in (0, 1) then raise exception 'Pick True or False as the right answer'; end if;
  else
    select array_agg(left(trim(o), 300) order by n) into v_opts from unnest(p_options) with ordinality as t(o, n) where coalesce(trim(o), '') <> '';
    if coalesce(array_length(v_opts, 1), 0) < 2 then raise exception 'Give at least two answers'; end if;
    if array_length(v_opts, 1) > 6 then raise exception 'Give at most six answers'; end if;
    if p_answer is null or p_answer < 0 or p_answer >= array_length(v_opts, 1) then raise exception 'Pick which answer is right'; end if;
  end if;
  if v_id is null then
    insert into public.quiz_questions (position_id, sort, prompt, options, answer, active, qtype, explanation, image_path)
    values (v_pos, coalesce((select max(sort) from public.quiz_questions where position_id = v_pos and removed_at is null), 0) + 1,
      left(trim(p_prompt), 500), v_opts, p_answer, coalesce(p_active, true), p_qtype, nullif(left(trim(p_explanation), 1500), ''), nullif(p_image_path, ''))
    returning id into v_id;
  else
    update public.quiz_questions set qtype = p_qtype, prompt = left(trim(p_prompt), 500), options = v_opts, answer = p_answer,
      explanation = nullif(left(trim(p_explanation), 1500), ''),
      image_path = case when coalesce(p_clear_image, false) then null else coalesce(nullif(p_image_path, ''), image_path) end,
      active = coalesce(p_active, active), updated_at = now() where id = v_id;
  end if;
  update public.quizzes set updated_at = now(), updated_by = auth.uid() where position_id = v_pos;
  return v_id;
end $$;

-- Remove keeps the row (versions and past attempts still point at it).
create or replace function public.admin_question_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.quiz_questions set removed_at = now(), active = false, updated_at = now() where id = p_id and removed_at is null;
  if not found then raise exception 'Question not found'; end if;
end $$;

-- Generic reorder: p_kind = question | section | media | requirement; p_dir = -1 (up) or 1 (down)
create or replace function public.admin_move(p_kind text, p_id uuid, p_dir int) returns void language plpgsql security definer set search_path = '' as $$
declare v_tbl text; v_pos uuid; v_ids uuid[]; i int; j int; extra text := '';
begin
  perform public.admin_require();
  v_tbl := case p_kind when 'question' then 'quiz_questions' when 'section' then 'study_sections' when 'media' then 'study_media' when 'requirement' then 'evaluation_requirements' end;
  if v_tbl is null then raise exception 'Unknown list'; end if;
  if p_kind in ('question','requirement') then extra := ' and removed_at is null'; end if;
  execute format('select position_id from public.%I where id = $1', v_tbl) into v_pos using p_id;
  if v_pos is null then raise exception 'Not found'; end if;
  execute format('select array_agg(id order by sort, created_at) from public.%I where position_id = $1%s', v_tbl, extra) into v_ids using v_pos;
  i := array_position(v_ids, p_id); j := i + sign(coalesce(p_dir, 0))::int;
  if j < 1 or j > array_length(v_ids, 1) then return; end if;
  v_ids[i] := v_ids[j]; v_ids[j] := p_id;
  execute format('update public.%I t set sort = x.n from unnest($1) with ordinality as x(id, n) where t.id = x.id', v_tbl) using v_ids;
end $$;

create or replace function public.admin_section_save(p_id uuid, p_position uuid, p_title text, p_body text, p_tip text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform public.admin_require();
  if length(trim(coalesce(p_title, ''))) < 1 then raise exception 'Give the section a title'; end if;
  if v_id is null then
    perform public.admin_quiz_ensure(p_position);
    insert into public.study_sections (position_id, sort, title, body, tip)
    values (p_position, coalesce((select max(sort) from public.study_sections where position_id = p_position), 0) + 1, left(trim(p_title), 160),
      nullif(left(trim(p_body), 8000), ''), nullif(left(trim(p_tip), 600), '')) returning id into v_id;
  else
    update public.study_sections set title = left(trim(p_title), 160), body = nullif(left(trim(p_body), 8000), ''), tip = nullif(left(trim(p_tip), 600), ''), updated_at = now() where id = v_id;
    if not found then raise exception 'Section not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function public.admin_section_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform public.admin_require(); delete from public.study_sections where id = p_id; end $$;

create or replace function public.admin_media_save(p_position uuid, p_section uuid, p_kind text, p_title text, p_path text, p_url text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.admin_quiz_ensure(p_position);
  if p_kind not in ('image','pdf','video','video_link','link') then raise exception 'Unknown kind of material'; end if;
  if p_kind in ('video_link','link') and coalesce(p_url, '') !~* '^https?://' then raise exception 'Links must start with http:// or https://'; end if;
  if p_kind in ('image','pdf','video') and coalesce(p_path, '') = '' then raise exception 'Upload a file first'; end if;
  if p_section is not null and not exists (select 1 from public.study_sections where id = p_section and position_id = p_position) then raise exception 'Unknown section'; end if;
  insert into public.study_media (position_id, section_id, kind, title, path, url, sort)
  values (p_position, p_section, p_kind, nullif(left(trim(p_title), 160), ''), nullif(p_path, ''), nullif(left(trim(p_url), 600), ''),
    coalesce((select max(sort) from public.study_media where position_id = p_position), 0) + 1) returning id into v_id;
  return v_id;
end $$;
create or replace function public.admin_media_remove(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin perform public.admin_require(); delete from public.study_media where id = p_id returning path into v_path; return v_path; end $$;

create or replace function public.admin_requirement_save(p_id uuid, p_position uuid, p_text text, p_required boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform public.admin_require();
  if length(trim(coalesce(p_text, ''))) < 3 then raise exception 'Describe the requirement'; end if;
  if v_id is null then
    perform public.admin_quiz_ensure(p_position);
    insert into public.evaluation_requirements (position_id, sort, text, required)
    values (p_position, coalesce((select max(sort) from public.evaluation_requirements where position_id = p_position and removed_at is null), 0) + 1,
      left(trim(p_text), 400), coalesce(p_required, true)) returning id into v_id;
  else
    update public.evaluation_requirements set text = left(trim(p_text), 400), required = coalesce(p_required, required) where id = v_id and removed_at is null;
    if not found then raise exception 'Requirement not found'; end if;
  end if;
  return v_id;
end $$;
create or replace function public.admin_requirement_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform public.admin_require(); update public.evaluation_requirements set removed_at = now() where id = p_id; end $$;

-- Results: every attempt (newest first), optionally for one position and/or a name or email.
create or replace function public.admin_quiz_results(p_position uuid, p_search text)
returns table (attempt_id uuid, user_id uuid, tech_name text, tech_email text, acronym text, position_id uuid, version int, score int, total int, passed boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return query select a.id, a.user_id, pr.full_name, pr.email, p.acronym, p.id, a.version, a.score, a.total, a.passed, a.created_at
  from public.quiz_attempts a join public.av_positions p on p.id = a.position_id left join public.profiles pr on pr.id = a.user_id
  where (p_position is null or a.position_id = p_position)
    and (coalesce(trim(p_search), '') = '' or pr.full_name ilike '%' || trim(p_search) || '%' or pr.email ilike '%' || trim(p_search) || '%')
  order by a.created_at desc limit 500;
end $$;

-- One tech's verification history: quiz passes, hands-on evaluations, gear badges and every attempt.
create or replace function public.admin_tech_history(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object(
    'profile', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'city', p.city) from public.profiles p where p.id = p_user),
    'verified', coalesce((select jsonb_agg(jsonb_build_object('acronym', ap.acronym, 'at', v.verified_at) order by v.verified_at) from public.tech_verifications v join public.av_positions ap on ap.id = v.position_id where v.user_id = p_user), '[]'),
    'evaluated', coalesce((select jsonb_agg(jsonb_build_object('acronym', ap.acronym, 'at', e.evaluated_at, 'by', o.name) order by e.evaluated_at) from public.tech_evaluations e join public.av_positions ap on ap.id = e.position_id left join public.orgs o on o.id = e.org_id where e.user_id = p_user), '[]'),
    'gear', coalesce((select jsonb_agg(jsonb_build_object('acronym', ap.acronym, 'at', g.verified_at) order by g.verified_at) from public.tech_gear_verifications g join public.av_positions ap on ap.id = g.position_id where g.user_id = p_user), '[]'),
    'evaluations', coalesce((select jsonb_agg(jsonb_build_object('acronym', ap.acronym, 'org', o.name, 'status', r.status, 'scheduled_at', r.scheduled_at, 'fee', r.fee, 'paid', r.paid, 'at', r.created_at) order by r.created_at desc)
      from public.evaluation_requests r join public.av_positions ap on ap.id = r.position_id join public.orgs o on o.id = r.org_id where r.user_id = p_user), '[]'),
    'attempts', coalesce((select jsonb_agg(jsonb_build_object('acronym', ap.acronym, 'version', a.version, 'score', a.score, 'total', a.total, 'passed', a.passed, 'at', a.created_at) order by a.created_at desc)
      from public.quiz_attempts a join public.av_positions ap on ap.id = a.position_id where a.user_id = p_user), '[]'));
end $$;

revoke all on function public.quiz_check_can_take(uuid), public.quiz_start(uuid), public.quiz_submit_session(uuid, jsonb), public.quiz_submit(uuid, jsonb),
  public.quiz_session_review(uuid, jsonb), public.quiz_overview(), public.set_evaluation_check(uuid, uuid, boolean), public.update_evaluation(uuid, text, timestamptz, text, text),
  public.admin_require(), public.admin_quiz_ensure(uuid), public.admin_quiz_list(), public.admin_quiz_get(uuid), public.admin_quiz_settings(uuid, int, int, int, text),
  public.admin_quiz_status(uuid, text), public.admin_question_save(uuid, uuid, text, text, text[], int, text, text, boolean, boolean), public.admin_question_remove(uuid),
  public.admin_move(text, uuid, int), public.admin_section_save(uuid, uuid, text, text, text), public.admin_section_remove(uuid),
  public.admin_media_save(uuid, uuid, text, text, text, text), public.admin_media_remove(uuid), public.admin_requirement_save(uuid, uuid, text, boolean),
  public.admin_requirement_remove(uuid), public.admin_quiz_results(uuid, text), public.admin_tech_history(uuid) from public, anon;
grant execute on function public.quiz_start(uuid), public.quiz_submit_session(uuid, jsonb), public.quiz_submit(uuid, jsonb),
  public.quiz_session_review(uuid, jsonb), public.quiz_overview(), public.set_evaluation_check(uuid, uuid, boolean), public.update_evaluation(uuid, text, timestamptz, text, text),
  public.admin_quiz_list(), public.admin_quiz_get(uuid), public.admin_quiz_settings(uuid, int, int, int, text),
  public.admin_quiz_status(uuid, text), public.admin_question_save(uuid, uuid, text, text, text[], int, text, text, boolean, boolean), public.admin_question_remove(uuid),
  public.admin_move(text, uuid, int), public.admin_section_save(uuid, uuid, text, text, text), public.admin_section_remove(uuid),
  public.admin_media_save(uuid, uuid, text, text, text, text), public.admin_media_remove(uuid), public.admin_requirement_save(uuid, uuid, text, boolean),
  public.admin_requirement_remove(uuid), public.admin_quiz_results(uuid, text), public.admin_tech_history(uuid) to authenticated;
revoke execute on function public.quiz_check_can_take(uuid), public.admin_require(), public.admin_quiz_ensure(uuid) from authenticated;

-- ---------- starting content: today's study guides (intro becomes the quiz intro) ----------
update public.quizzes set intro = 'The A1 runs the audio for the show: mixes the room, keeps every mic clean and safe, and leads the audio crew. This guide covers what you need to know for the A1 quiz.' where position_id = (select id from public.av_positions where acronym = 'A1' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'Feedback: catch it fast', 'Feedback is a loop: a mic picks up its own sound from a speaker and it builds into a ring or squeal.

When a mic starts to ring, act on that channel first. Bring its level down right away, then find the ringing frequency and cut it with a narrow EQ notch. Turning the whole system up or down just moves the problem around.

Prevent it before doors: ring out the system, keep mics behind the speakers, and coach presenters not to walk in front of the PA.', 'Fix the one channel that''s ringing, not the whole room.'),
  (2, 'Phantom power', 'Condenser mics and many DI boxes need power sent up the mic cable. That''s phantom power, and the standard is +48 volts.

Turn phantom on and off with the channel muted, so you don''t send a pop through the PA.', null),
  (3, 'Gain staging', 'Gain staging means setting the level at each step (preamp, channel, bus, output) so the signal is strong and clean everywhere along the way.

Too little gain and you add noise when you turn it up later. Too much and it clips (distorts). Aim for a healthy level with room to spare for a presenter who suddenly gets loud. That spare room is called headroom.', null),
  (4, 'Balanced lines', 'XLR mic cables are balanced: they carry the signal twice, one copy flipped. Noise picked up along the cable lands on both copies equally, and the input cancels it out.

That''s why long runs across a ballroom use balanced lines, and why unbalanced cables (like a guitar cable) should stay short.', null),
  (5, 'Wireless frequencies', 'Wireless mics share the air with TV stations and phone networks. Always scan the room and coordinate frequencies before the show.

In the US, part of the old TV band was sold to mobile carriers. Since July 2020, wireless mics can no longer use the 600 MHz band: 617–652 MHz and 663–698 MHz. Older gear tuned there has to be retuned or retired.

Keep a spare, coordinated frequency ready for a backup mic.', null),
  (6, 'Remote presenters and mix-minus', 'When someone joins by video call, send them the program audio without their own voice in it. That''s called a mix-minus.

If they get their own voice back, they hear a delayed echo of themselves and it can loop back into the room.', null),
  (7, 'Delay speakers', 'In a long room, delay speakers fill the back. They must be delayed so their sound arrives together with the sound from the main PA, not ahead of it.

Sound travels roughly 1 foot per millisecond (a bit more than 1,100 feet per second). So a delay speaker 30 feet past the mains needs around 27–30 ms. Measure the distance and set the delay to match, then fine-tune by ear.', 'Rule of thumb: about 1 ms per foot.'),
  (8, 'Filters and EQ', 'A high-pass filter (also called a low-cut) removes everything below a set frequency. On voices, it cleans up rumble, air handling noise and mic bumps without hurting the voice.

Use EQ to fix problems first (cut), then to shape tone (boost) only if needed.', null),
  (9, 'Line check, then sound check', 'A line check comes first: confirm every input arrives at the console on the right channel and every output (mains, delays, monitors, record feed) works.

Sound check comes after: set levels and tone with the real presenters or performers.', null),
  (10, 'Two mics, one voice', 'When two open mics pick up the same voice from different distances, the two signals arrive at slightly different times and cancel each other at some frequencies. That''s comb filtering, and it sounds thin and hollow.

Keep only the mic that''s in use open. If two people share a podium, ride the faders.', null)
) as x(sort, title, body, tip) where p.acronym = 'A1' and p.active;
update public.quizzes set intro = 'The A2 supports the A1: runs cable, mics presenters, manages wireless packs and batteries, and keeps the stage safe. This guide covers what you need for the A2 quiz.' where position_id = (select id from public.av_positions where acronym = 'A2' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'Cable care', 'Coil mic and signal cables over-under: one loop the normal way, the next loop with a twist the opposite way. The cable lays out flat with no kinks and lasts much longer.

Never wrap cable around your elbow. It twists the wires inside and ruins the cable.', null),
  (2, 'Placing a lav', 'Clip a lav at the center of the chest, about a hand''s width below the chin (6–8 inches). It picks up the voice evenly when the presenter turns their head.

Keep it away from jewelry, lanyards, scarves and anything that rubs. Hide the cable under clothing and leave a little slack.', null),
  (3, 'Before you hand over a pack', 'Put in fresh batteries, check the pack is on the right channel and matches its receiver, make sure it isn''t muted, and do a quick talk test with the A1.

Label packs so you know which presenter has which mic.', null),
  (4, 'Low battery mid-show', 'Don''t walk onstage during a session. Tell the A1 on comms, get a fresh pack ready on the same channel, and swap at the next break or when the A1 says so.

Track battery hours on a sheet so this rarely happens.', null),
  (5, 'XLR basics', 'An XLR has three pins: pin 1 is the shield (ground), pin 2 is hot (+), pin 3 is cold (−).

A broken pin 1 often shows up as hum or buzz, so test suspect cables before the show.', null),
  (6, 'Speakon connectors', 'Speakon connectors carry high-power speaker level from an amplifier to a passive speaker. They lock in place and are built for that current.

Never use a mic cable for speaker level, and never plug a speaker line into a mic input.', null),
  (7, 'DI boxes', 'A DI (direct input) box takes an unbalanced, instrument- or line-level signal, like a laptop or keyboard, and turns it into a balanced, mic-level signal the console can take over a long XLR run.

Many DIs have a ground-lift switch, which helps with hum.', null),
  (8, 'Hum and ground loops', 'A laptop or playback device can add hum when it''s grounded differently from the audio system. Fix it with a DI or an audio isolator and use the ground lift.

Never break or tape over the ground pin on a power plug. That ground is what keeps people from getting shocked.', 'Safety first: the power ground stays.'),
  (9, 'Coaching presenters', 'Handheld: hold it a few inches from the mouth (about 2–4), pointed at the mouth, and keep it there when you turn your head.

Podium gooseneck: aim it at the mouth from about 6–12 inches away.', null),
  (10, 'Comms language', '"Hot" means a mic is live (unmuted) and the room can hear it. Treat every hot mic as if everyone is listening.

Keep comms short: who you''re talking to, then what you need.', null)
) as x(sort, title, body, tip) where p.acronym = 'A2' and p.active;
update public.quizzes set intro = 'The V1 runs video for the show: the switcher, the screens and projectors, cameras, recording and presenter playback. This guide covers what you need for the V1 quiz.' where position_id = (select id from public.av_positions where acronym = 'V1' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'Resolutions', '720p is 1280 × 720. 1080p is 1920 × 1080. 4K UHD is 3840 × 2160. The "p" means progressive: every line drawn every frame.

Set the whole chain (source, switcher, outputs, display) to one format where you can.', null),
  (2, 'EDID', 'EDID is the information a display (or switcher input) sends back to a source to say which resolutions and formats it can take.

A laptop picks its output based on EDID. Managing EDID on the switcher keeps every presenter laptop outputting the same, correct format.', null),
  (3, 'HDCP', 'HDCP is copy protection on some video (streaming services, Blu-ray). If any device in the chain doesn''t support it, protected content shows black while everything else looks fine.

Ask presenters about protected video ahead of time and test it on the actual system.', null),
  (4, 'Frame rates', 'North American video runs at 29.97 or 59.94 frames per second (often called 30 and 60). Europe uses 25 and 50.

Keep cameras, switcher and recorders on the same rate to avoid stutter.', null),
  (5, 'Projector brightness', 'Projector brightness is rated in ANSI lumens. Bigger screens and brighter rooms need more lumens.

Flat panels and LED walls are rated in nits, which measures light from the screen itself.', null),
  (6, 'Aspect ratio', '16:9 is widescreen; 4:3 is the old square shape. Showing 4:3 on a 16:9 screen without stretching leaves bars on the left and right. That''s called pillarboxing.

Bars top and bottom (wide content on a squarer screen) is letterboxing.', null),
  (7, 'SDI vs HDMI', 'SDI runs much farther than HDMI (often 100 m or more, depending on the format), uses one coax cable, and has locking BNC connectors that don''t pull out.

That''s why cameras and long runs use SDI, and HDMI stays short or goes through an extender.', null),
  (8, 'Switcher: preview and program', 'Program is what the audience sees right now. Preview is where you set up the next shot before you take it.

Always check preview before you cut, so mistakes never reach the screen.', null),
  (9, 'Confidence monitors', 'Downstage confidence monitors face the presenter so they can see their current slide, next slide or notes, and a timer, without turning around to read the big screen.', null),
  (10, 'Blending', 'Edge blending overlaps two or more projectors and fades the overlap so they make one seamless, extra-wide image.

It needs matched projectors and careful alignment and color matching.', null)
) as x(sort, title, body, tip) where p.acronym = 'V1' and p.active;
update public.quizzes set intro = 'The V2 supports the V1: runs and dresses video cable, sets up projectors and screens, helps presenters connect, and runs record and cameras when asked. This guide covers what you need for the V2 quiz.' where position_id = (select id from public.av_positions where acronym = 'V2' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'HDMI length', 'A standard passive HDMI cable is reliable to about 15 meters (50 feet). Longer runs need an active cable, an extender, fiber or HDBaseT.', null),
  (2, 'HDBaseT', 'HDBaseT sends video (and often audio, control and power) over a single Cat6 cable, up to about 100 meters (328 feet). A transmitter goes at one end and a receiver at the other.', null),
  (3, 'When a laptop shows nothing', 'Start simple: is the cable fully seated at both ends, is the right input selected, and is the laptop set to duplicate or extend its display?

On Windows, the Windows key + P opens the display mode menu. On a Mac, use System Settings → Displays.

Only after the simple checks should you reboot or swap gear, and tell the V1 what you''re doing.', null),
  (4, 'White balance', 'Different lights have different colors. White balance tells the camera what white looks like under the room''s light, so skin tones and whites look natural.', null),
  (5, 'Connectors', 'SDI uses BNC connectors: push and twist to lock. HDMI has no lock, so secure it with a strain relief or tie.

Cat6 (RJ45) carries network and HDBaseT.', null),
  (6, 'Lens shift vs keystone', 'Keystone correction squeezes the picture digitally to fix a trapezoid shape, which softens the image and loses resolution.

Lens shift moves the image optically and keeps every pixel. Position the projector well and use lens shift first; keystone is the last resort.', null),
  (7, 'Taping cable', 'Use gaff tape on carpet and floors. It holds well and comes off clean. Duct tape leaves sticky residue that venues will charge for.

Across walkways, use a cable ramp or tape the full width so nobody trips.', null),
  (8, 'Scalers', 'A scaler converts a video signal from one resolution to another, so a source matches what the display or switcher needs.', null),
  (9, 'Recording with sound', 'The recording should get its audio from the audio console (a clean mix sent to video), not from a camera mic. Ask the A1 for the record feed and check levels before doors.', null),
  (10, 'Teamwork', 'Tell the V1 before you change anything on a live path. Label both ends of every cable you run.', null)
) as x(sort, title, body, tip) where p.acronym = 'V2' and p.active;
update public.quizzes set intro = 'The L1 leads lighting for the show: designs or follows the plot, programs and runs the console, manages power and safety, and leads the lighting crew. This guide covers what you need for the L1 quiz.' where position_id = (select id from public.av_positions where acronym = 'L1' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'DMX universes', 'DMX sends control from the console to fixtures. One DMX universe has 512 channels. Big rigs use several universes.', null),
  (2, 'DMX cabling', 'DMX runs as a daisy chain from fixture to fixture. Put a terminator (a 120-ohm resistor plug) at the end of each chain to stop the signal reflecting back and causing flicker.

Use proper 120-ohm DMX data cable. Mic cable looks the same but can cause glitches on longer runs.', null),
  (3, 'Color temperature', 'Tungsten (old theatrical lamps) is about 3200 K, warm and orange. Daylight is about 5600 K, cooler and bluer.

Match color temperature across the stage, especially on camera.', null),
  (4, 'Front light', 'The classic front-light angle for a presenter is about 45 degrees up and 45 degrees to each side, from two directions. It lights the face evenly with soft shadows.

Light from straight on flattens the face; light from too high puts the eyes in shadow.', null),
  (5, 'DMX over a network', 'Art-Net and sACN carry DMX over Ethernet, so many universes can travel on one network cable to nodes near the fixtures.', null),
  (6, 'LEDs on camera', 'LED fixtures dim by switching on and off very fast. Cameras can catch that as flicker or rolling bands.

Fix it by raising the fixture''s refresh (PWM) rate, or by adjusting the camera''s shutter or frame rate. Test on camera before the show.', null),
  (7, 'Power math', 'Watts = volts × amps. A 20 A circuit at 120 V is 2,400 W, but for loads that run for hours you plan for only 80% of the breaker rating (1,920 W).

So divide 1,920 W by each fixture''s draw to see how many fit on one circuit.', 'Plan to 80% of the breaker.'),
  (8, 'Haze in venues', 'Haze can set off smoke detectors. Hotels and convention centers usually need notice, may isolate detectors, and may require a paid fire watch. Always get written approval before you run haze.', null),
  (9, 'Uplighting', 'Uplighting puts fixtures on the floor at the base of the walls, aimed up to wash the walls with color. It''s one of the most common looks in ballrooms.', null),
  (10, 'Leading the crew', 'Walk the rig before power-up, confirm every hung fixture is safetied, and assign circuits so no breaker is overloaded.', null)
) as x(sort, title, body, tip) where p.acronym = 'L1' and p.active;
update public.quizzes set intro = 'The L2 supports the L1: hangs, cables, addresses and focuses fixtures, and keeps the rig safe. This guide covers what you need for the L2 quiz.' where position_id = (select id from public.av_positions where acronym = 'L2' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'Safety cables', 'Every hung fixture gets a safety cable in addition to its clamp, wrapped through the fixture and around the pipe or truss. If the clamp fails, the safety catches it.', 'No safety, no hang.'),
  (2, 'Addressing fixtures', 'Each fixture''s DMX start address must match where the console has it patched. Otherwise the console''s controls move the wrong light.

A fixture uses a block of channels starting at its address. The next fixture starts right after that block: start address + channel count. For example, an 8-channel fixture at 1 uses 1–8, so the next starts at 9.', null),
  (3, 'Truss safety', 'Stay clear when truss is going up or coming down. Never stand or walk under a moving load. Wear a hard hat in the work area.', null),
  (4, 'Focusing', 'Focusing means aiming each light and setting its size, shape and edge so it hits exactly where the designer wants.', null),
  (5, 'Gels and color correction', 'CTO (color temperature orange) warms light up toward tungsten. CTB (color temperature blue) cools it toward daylight.', null),
  (6, 'Ladders', 'Set an extension ladder at a 4-to-1 angle: 1 foot out from the wall for every 4 feet of height. Keep three points of contact and have someone foot the ladder.', null),
  (7, 'Moving heads', 'A moving head pans and tilts on its own, run from the console, and often changes color, gobo and focus too. Keep clear of its full swing when it''s live.', null),
  (8, 'Hot fixtures', 'Fixtures get very hot. Let them cool and wear gloves before you touch, focus or strike them.', null),
  (9, 'Breakers', 'If a breaker trips as you add fixtures, the circuit is overloaded. Move some fixtures to another circuit and tell the L1.

Never tape a breaker on, swap in a bigger one, or keep resetting it.', null),
  (10, 'Working with the L1', 'Confirm addresses and circuits with the L1''s paperwork, and report any fixture that doesn''t respond, so it can be fixed before focus.', null)
) as x(sort, title, body, tip) where p.acronym = 'L2' and p.active;
update public.quizzes set intro = 'The General AV tech runs breakout rooms and smaller sessions: projector and screen, laptop, mics and the presenter''s needs, often on their own. This guide covers what you need for the GAV quiz.' where position_id = (select id from public.av_positions where acronym = 'GAV' and active);
insert into public.study_sections (position_id, sort, title, body, tip) select p.id, x.sort, x.title, x.body, x.tip from public.av_positions p, (values
  (1, 'Before each session', 'Check the basics that every presenter needs: their laptop shows on the screen, the mic works at a good level, and the clicker advances slides.

Do it before the room fills, then stay close for the first few minutes.', null),
  (2, 'Clickers', 'If a clicker won''t advance, check that its USB receiver is plugged in, the batteries are good, and PowerPoint (or the presentation app) is the active window on the laptop.

Keep spare batteries and a spare clicker in your kit.', null),
  (3, 'Podium mics', 'Aim the gooseneck at the presenter''s mouth from about 6–12 inches away. Remind them to stay at the podium or switch to a lav.', null),
  (4, 'Feedback in a small room', 'If the podium mic squeals, bring the level down and make sure the mic isn''t pointed toward a speaker. Speakers should be in front of the mics, facing the audience.', null),
  (5, 'The reset between sessions', 'Close the last presenter''s files, load the next deck, put in fresh batteries, and test the mic and screen again. Every session should start like the first one.', null),
  (6, 'Cables and walkways', 'Tape cables down with gaff tape or run them under a cable ramp. Never leave loose cable where people walk, and don''t use duct tape on venue floors.', null),
  (7, 'Video with sound', 'If a presenter plays video, their laptop audio has to reach the room''s sound system, through HDMI or an audio cable into the mixer. Test it before the session, not during.', null),
  (8, 'Audience mics', 'Keep a Q&A mic muted until someone is speaking, then unmute. It stops bumps and side conversations from going through the room.', null),
  (9, 'Adapters', 'Many laptops only have USB-C. Carry USB-C to HDMI adapters (and a Mini DisplayPort adapter for older Macs) so no presenter is stuck.', null),
  (10, 'Projector setup', 'If the image is a trapezoid, move or level the projector first and use lens shift. Use keystone only as a last step, since it softens the picture.', null)
) as x(sort, title, body, tip) where p.acronym = 'GAV' and p.active;

-- ---------- starting content: hands-on evaluation checklists (DRAFTS) ----------
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Line check and sound check a small system from scratch'),
  (2, 'Ring out a podium mic and a lav before doors'),
  (3, 'Scan, coordinate and set up 4 wireless mics'),
  (4, 'Build a mix-minus for a remote presenter'),
  (5, 'Catch and fix feedback during a mock session')
) as x(sort, t) where p.acronym = 'A1' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Mic a presenter with a lav and with an earset'),
  (2, 'Run and coil mic cable over-under'),
  (3, 'Swap a wireless pack mid-session on the A1''s cue'),
  (4, 'Set up a DI for laptop audio and clear a ground hum')
) as x(sort, t) where p.acronym = 'A2' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Build a switcher show with 3 sources and saved presets'),
  (2, 'Set formats so two laptops switch cleanly'),
  (3, 'Feed the confidence monitors'),
  (4, 'Record the program with audio from the console')
) as x(sort, t) where p.acronym = 'V1' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Set up a projector and screen using lens shift, not keystone'),
  (2, 'Run an SDI or HDBaseT line and fix a no-signal fault'),
  (3, 'Connect a USB-C presenter laptop and test it'),
  (4, 'Dress and tape cables safely across a walkway')
) as x(sort, t) where p.acronym = 'V2' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Patch and address fixtures on a console'),
  (2, 'Build three looks: walk-in, presenter, camera-friendly'),
  (3, 'Work out circuit loads for the rig'),
  (4, 'Find and fix a DMX chain fault')
) as x(sort, t) where p.acronym = 'L1' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Hang and safety a fixture correctly'),
  (2, 'Address fixtures to a given patch'),
  (3, 'Focus front light on a presenter mark'),
  (4, 'Show safe ladder use and handling of hot fixtures')
) as x(sort, t) where p.acronym = 'L2' and p.active;
insert into public.evaluation_requirements (position_id, sort, text) select p.id, x.sort, x.t from public.av_positions p, (values
  (1, 'Set up a breakout room end to end in 20 minutes'),
  (2, 'Fix a clicker that won''t advance and a laptop with no picture'),
  (3, 'Reset the room between sessions'),
  (4, 'Play a presenter''s video with sound through the room')
) as x(sort, t) where p.acronym = 'GAV' and p.active;
