-- Gear lists and gear quizzes per position (Kevin, Dec 7). MyAVSpace admins manage the gear (brand, model, category,
-- photo, description, tips, manual link) and write the questions for each piece. Techs browse the list, tick gear they
-- can run (companies see it), and take a gear quiz (up to 10 random questions, pass at 80%, retry after 24 h).
-- Passing gives a separate "Gear" badge. Starter gear and questions are DRAFTS for Kevin.

create table public.gear_items (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (length(trim(brand)) between 1 and 80),
  model text not null check (length(trim(model)) between 1 and 120),
  category text not null check (length(trim(category)) between 1 and 60),
  description text, tips text, manual_url text check (manual_url is null or manual_url ~* '^https?://'),
  photo_path text,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.gear_item_positions (
  gear_id uuid not null references public.gear_items(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  primary key (gear_id, position_id)
);
create index gear_item_positions_position on public.gear_item_positions (position_id);
create table public.gear_questions (
  id uuid primary key default gen_random_uuid(),
  gear_id uuid not null references public.gear_items(id) on delete cascade,
  prompt text not null check (length(trim(prompt)) between 5 and 500),
  options text[] not null check (array_length(options, 1) between 2 and 6),
  answer smallint not null check (answer >= 0 and answer < array_length(options, 1)),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index gear_questions_gear on public.gear_questions (gear_id) where active;
create table public.gear_quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  question_ids uuid[] not null,
  score int, total int, passed boolean,
  created_at timestamptz not null default now(), finished_at timestamptz
);
create index gear_quiz_sessions_user on public.gear_quiz_sessions (user_id, position_id, created_at desc);
create table public.tech_gear_verifications (
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  verified_at timestamptz not null default now(),
  primary key (user_id, position_id)
);
create table public.user_gear (
  user_id uuid not null references auth.users(id) on delete cascade,
  gear_id uuid not null references public.gear_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, gear_id)
);
create index user_gear_gear on public.user_gear (gear_id);

alter table public.gear_items enable row level security;
alter table public.gear_item_positions enable row level security;
alter table public.gear_questions enable row level security;          -- no policies: only functions read it
alter table public.gear_quiz_sessions enable row level security;
alter table public.tech_gear_verifications enable row level security;
alter table public.user_gear enable row level security;
create policy gear_items_select on public.gear_items for select to authenticated using (active or public.is_pilot_admin());
create policy gear_item_positions_select on public.gear_item_positions for select to authenticated using (true);
create policy gear_quiz_sessions_select on public.gear_quiz_sessions for select to authenticated using (user_id = (select auth.uid()) or public.is_pilot_admin());
create policy tech_gear_verifications_select on public.tech_gear_verifications for select to authenticated
  using (user_id = (select auth.uid()) or public.is_pilot_admin()
    or exists (select 1 from public.profiles p where p.id = tech_gear_verifications.user_id) or public.sees_discoverable(user_id));
create policy user_gear_select on public.user_gear for select to authenticated
  using (user_id = (select auth.uid()) or public.is_pilot_admin()
    or exists (select 1 from public.profiles p where p.id = user_gear.user_id) or public.sees_discoverable(user_id));
revoke all on public.gear_items, public.gear_item_positions, public.gear_questions, public.gear_quiz_sessions,
  public.tech_gear_verifications, public.user_gear from anon, authenticated, public;
grant select on public.gear_items, public.gear_item_positions, public.gear_quiz_sessions, public.tech_gear_verifications, public.user_gear to authenticated;

-- Gear photos: anyone signed in can view; only MyAVSpace admins upload or remove.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gear-photos', 'gear-photos', true, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy gear_photos_insert on storage.objects for insert to authenticated with check (bucket_id = 'gear-photos' and public.is_pilot_admin());
create policy gear_photos_update on storage.objects for update to authenticated using (bucket_id = 'gear-photos' and public.is_pilot_admin());
create policy gear_photos_delete on storage.objects for delete to authenticated using (bucket_id = 'gear-photos' and public.is_pilot_admin());

-- ---------- tech side ----------
create or replace function public.gear_status()
returns table (position_id uuid, items int, questions int, passed_at timestamptz, last_score int, last_total int, next_try timestamptz, can_run int)
language sql stable security definer set search_path = '' as $$
  select p.id,
    (select count(*)::int from public.gear_item_positions gp join public.gear_items g on g.id = gp.gear_id and g.active where gp.position_id = p.id),
    (select count(*)::int from public.gear_item_positions gp join public.gear_items g on g.id = gp.gear_id and g.active
       join public.gear_questions q on q.gear_id = g.id and q.active where gp.position_id = p.id),
    v.verified_at, s.score, s.total,
    case when v.verified_at is null and s.passed is false and s.finished_at > now() - interval '24 hours' then s.finished_at + interval '24 hours' end,
    (select count(*)::int from public.user_gear ug join public.gear_item_positions gp on gp.gear_id = ug.gear_id where ug.user_id = auth.uid() and gp.position_id = p.id)
  from public.av_positions p
  left join public.tech_gear_verifications v on v.position_id = p.id and v.user_id = auth.uid()
  left join lateral (select x.score, x.total, x.passed, x.finished_at from public.gear_quiz_sessions x
    where x.user_id = auth.uid() and x.position_id = p.id and x.finished_at is not null order by x.finished_at desc limit 1) s on true
  where auth.uid() is not null and exists (select 1 from public.gear_item_positions gp join public.gear_items g on g.id = gp.gear_id and g.active where gp.position_id = p.id);
$$;

create or replace function public.gear_list(p_position uuid)
returns table (id uuid, brand text, model text, category text, description text, tips text, manual_url text, photo_path text, can_run boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.brand, g.model, g.category, g.description, g.tips, g.manual_url, g.photo_path,
    exists (select 1 from public.user_gear ug where ug.user_id = auth.uid() and ug.gear_id = g.id)
  from public.gear_items g join public.gear_item_positions gp on gp.gear_id = g.id
  where gp.position_id = p_position and g.active and auth.uid() is not null
  order by g.category, g.sort, g.brand, g.model;
$$;

create or replace function public.set_can_run(p_gear uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.gear_items where id = p_gear and active) then raise exception 'Unknown gear'; end if;
  if coalesce(p_on, false) then insert into public.user_gear (user_id, gear_id) values (auth.uid(), p_gear) on conflict do nothing;
  else delete from public.user_gear where user_id = auth.uid() and gear_id = p_gear; end if;
end $$;

create or replace function public.gear_quiz_start(p_position uuid)
returns table (session_id uuid, id uuid, prompt text, options jsonb)
language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[]; v_sid uuid; v_last public.gear_quiz_sessions;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from public.tech_gear_verifications where user_id = auth.uid() and position_id = p_position) then raise exception 'You already passed this gear quiz'; end if;
  select * into v_last from public.gear_quiz_sessions where user_id = auth.uid() and position_id = p_position and finished_at is not null order by finished_at desc limit 1;
  if found and not v_last.passed and v_last.finished_at > now() - interval '24 hours' then
    raise exception 'You can try this gear quiz again after %', to_char((v_last.finished_at + interval '24 hours') at time zone 'America/New_York', 'Mon DD at HH12:MI AM') || ' ET'; end if;
  select array_agg(x.id) into v_ids from (select q.id from public.gear_questions q join public.gear_items g on g.id = q.gear_id and g.active
    join public.gear_item_positions gp on gp.gear_id = g.id and gp.position_id = p_position where q.active order by random() limit 10) x;
  if coalesce(array_length(v_ids, 1), 0) < 5 then raise exception 'This gear quiz isn''t ready yet'; end if;
  insert into public.gear_quiz_sessions (user_id, position_id, question_ids) values (auth.uid(), p_position, v_ids) returning gear_quiz_sessions.id into v_sid;
  return query select v_sid, q.id, q.prompt,
    (select jsonb_agg(jsonb_build_object('i', o.n - 1, 't', o.t) order by random()) from unnest(q.options) with ordinality as o(t, n))
  from public.gear_questions q where q.id = any(v_ids) order by random();
end $$;

create or replace function public.gear_quiz_submit(p_session uuid, p_answers jsonb)
returns table (score int, total int, passed boolean)
language plpgsql security definer set search_path = '' as $$
declare s public.gear_quiz_sessions; v_score int; v_total int; v_pass boolean;
begin
  select * into s from public.gear_quiz_sessions where id = p_session for update;
  if not found or s.user_id is distinct from auth.uid() then raise exception 'Quiz not found'; end if;
  if s.finished_at is not null then raise exception 'This quiz was already submitted'; end if;
  if s.created_at < now() - interval '3 hours' then raise exception 'This quiz timed out. Start it again.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'Bad answers'; end if;
  v_total := array_length(s.question_ids, 1);
  select count(*)::int into v_score from public.gear_questions q
   where q.id = any(s.question_ids) and (p_answers ->> q.id::text) ~ '^\d$' and (p_answers ->> q.id::text)::int = q.answer;
  v_pass := v_score >= ceil(v_total * 0.8);
  update public.gear_quiz_sessions set score = v_score, total = v_total, passed = v_pass, finished_at = now() where id = p_session;
  if v_pass then insert into public.tech_gear_verifications (user_id, position_id) values (auth.uid(), s.position_id) on conflict do nothing; end if;
  return query select v_score, v_total, v_pass;
end $$;

-- ---------- MyAVSpace admin ----------
create or replace function public.admin_save_gear(p_id uuid, p_positions uuid[], p_brand text, p_model text, p_category text,
  p_description text, p_tips text, p_manual_url text, p_photo_path text, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_url text := nullif(trim(p_manual_url), '');
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage gear'; end if;
  if coalesce(trim(p_brand), '') = '' or coalesce(trim(p_model), '') = '' or coalesce(trim(p_category), '') = '' then raise exception 'Enter brand, model and category'; end if;
  if coalesce(array_length(p_positions, 1), 0) = 0 then raise exception 'Pick at least one position'; end if;
  if v_url is not null and v_url !~* '^https?://' then raise exception 'The manual link must start with http:// or https://'; end if;
  if v_id is null then
    insert into public.gear_items (brand, model, category, description, tips, manual_url, photo_path, active)
    values (left(trim(p_brand), 80), left(trim(p_model), 120), left(trim(p_category), 60), nullif(left(trim(p_description), 1500), ''),
      nullif(left(trim(p_tips), 1500), ''), left(v_url, 500), nullif(p_photo_path, ''), coalesce(p_active, true)) returning id into v_id;
  else
    update public.gear_items set brand = left(trim(p_brand), 80), model = left(trim(p_model), 120), category = left(trim(p_category), 60),
      description = nullif(left(trim(p_description), 1500), ''), tips = nullif(left(trim(p_tips), 1500), ''), manual_url = left(v_url, 500),
      photo_path = coalesce(nullif(p_photo_path, ''), photo_path), active = coalesce(p_active, active), updated_at = now() where id = v_id;
    if not found then raise exception 'Gear not found'; end if;
  end if;
  delete from public.gear_item_positions where gear_id = v_id and not position_id = any(p_positions);
  insert into public.gear_item_positions (gear_id, position_id) select v_id, x from unnest(p_positions) x
    where exists (select 1 from public.av_positions where id = x) on conflict do nothing;
  return v_id;
end $$;

create or replace function public.admin_save_gear_question(p_id uuid, p_gear uuid, p_prompt text, p_options text[], p_answer int, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_opts text[];
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can write questions'; end if;
  select array_agg(left(trim(o), 300) order by n) into v_opts from unnest(p_options) with ordinality as t(o, n) where coalesce(trim(o), '') <> '';
  if length(trim(coalesce(p_prompt, ''))) < 5 then raise exception 'Write the question'; end if;
  if coalesce(array_length(v_opts, 1), 0) < 2 then raise exception 'Give at least two answers'; end if;
  if p_answer is null or p_answer < 0 or p_answer >= array_length(v_opts, 1) then raise exception 'Pick which answer is right'; end if;
  if v_id is null then
    if not exists (select 1 from public.gear_items where id = p_gear) then raise exception 'Gear not found'; end if;
    insert into public.gear_questions (gear_id, prompt, options, answer, active) values (p_gear, left(trim(p_prompt), 500), v_opts, p_answer, coalesce(p_active, true)) returning id into v_id;
  else
    update public.gear_questions set prompt = left(trim(p_prompt), 500), options = v_opts, answer = p_answer, active = coalesce(p_active, active) where id = v_id;
    if not found then raise exception 'Question not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_gear_bank()
returns table (gear_id uuid, brand text, model text, category text, description text, tips text, manual_url text, photo_path text, active boolean,
  position_ids uuid[], questions jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage gear'; end if;
  return query select g.id, g.brand, g.model, g.category, g.description, g.tips, g.manual_url, g.photo_path, g.active,
    coalesce((select array_agg(gp.position_id) from public.gear_item_positions gp where gp.gear_id = g.id), '{}'),
    coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'active', q.active) order by q.created_at)
      from public.gear_questions q where q.gear_id = g.id), '[]'::jsonb)
  from public.gear_items g order by g.category, g.brand, g.model;
end $$;

revoke all on function public.gear_status(), public.gear_list(uuid), public.set_can_run(uuid, boolean), public.gear_quiz_start(uuid),
  public.gear_quiz_submit(uuid, jsonb), public.admin_save_gear(uuid, uuid[], text, text, text, text, text, text, text, boolean),
  public.admin_save_gear_question(uuid, uuid, text, text[], int, boolean), public.admin_gear_bank() from public, anon;
grant execute on function public.gear_status(), public.gear_list(uuid), public.set_can_run(uuid, boolean), public.gear_quiz_start(uuid),
  public.gear_quiz_submit(uuid, jsonb), public.admin_save_gear(uuid, uuid[], text, text, text, text, text, text, text, boolean),
  public.admin_save_gear_question(uuid, uuid, text, text[], int, boolean), public.admin_gear_bank() to authenticated;

-- ---------- starter gear (DRAFTS) : one question each ----------
do $seed$
declare r record; v_gid uuid; v_pos uuid[];
begin
  for r in select * from (values
    -- audio (A1 + A2)
    ('A1,A2', 'Yamaha', 'CL5', 'Mixing console', 'Digital mixing console common in hotel ballrooms and general sessions. Connects to Rio stage boxes over a Dante network.', 'Save a show file before doors and keep a copy on a USB stick.', 'https://usa.yamaha.com/products/proaudio/mixers/cl_series/index.html',
      'Yamaha CL consoles connect to their Rio stage boxes over which audio network?', array['MADI','Dante','AES50','Analog multicore only'], 1),
    ('A1,A2', 'Shure', 'ULX-D', 'Wireless mics', 'Digital wireless microphone system (handhelds and bodypacks) with networked receivers.', 'Scan and coordinate with Wireless Workbench before assigning frequencies.', 'https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless',
      'Which Shure software is used to scan and coordinate ULX-D frequencies over the network?', array['Wireless Workbench','Dante Controller','Smaart','QLab'], 0),
    ('A1,A2', 'Sennheiser', 'EW-DX', 'Wireless mics', 'Digital wireless microphone system with handhelds and bodypacks.', 'Sync packs to the receiver by infrared or the Sennheiser app before handing them out.', 'https://www.sennheiser.com/en-us/catalog/products/wireless-systems/ew-dx',
      'What kind of product is the Sennheiser EW-DX?', array['A powered speaker','A digital wireless microphone system','A DI box','A mixing console'], 1),
    ('A1,A2', 'Shure', 'SM58', 'Microphone', 'Dynamic handheld vocal mic. Rugged, no batteries, no phantom power needed.', 'Great backup mic for any podium or Q&A.', 'https://www.shure.com/en-US/products/microphones/sm58',
      'Does a Shure SM58 need phantom power?', array['Yes, always','No, it is a dynamic mic','Only for long cable runs','Only on digital consoles'], 1),
    ('A1,A2', 'Countryman', 'E6', 'Microphone', 'Earset microphone worn over the ear, with the capsule near the corner of the mouth. Gives more level before feedback than a lav.', 'Match the earset color to the presenter''s skin tone and keep spare caps.', 'https://www.countryman.com/e6-earset',
      'What is a Countryman E6?', array['A gooseneck podium mic','An earset mic worn over the ear','A shotgun mic','A wireless receiver'], 1),
    ('A1,A2', 'Radial', 'JDI', 'DI box', 'Passive direct box with a transformer. Turns a laptop or instrument signal into a balanced mic-level signal, with a ground lift.', 'Use the ground lift switch if a laptop causes hum.', 'https://www.radialeng.com/product/jdi',
      'Does a passive DI like the Radial JDI need phantom power to work?', array['Yes','No','Only with laptops','Only with the ground lift on'], 1),
    ('A1,A2', 'QSC', 'K12.2', 'Speaker', 'Powered (active) 12-inch loudspeaker with a built-in amplifier. Takes a line-level signal and AC power.', 'Set the input to line level and keep the mixer output, not a speaker amp, feeding it.', 'https://www.qsc.com/live-sound/products/loudspeakers/powered-loudspeakers/k2-series/',
      'What does a powered speaker like the QSC K12.2 need?', array['A separate power amplifier','AC power and a line-level signal','Phantom power','Speakon from an amp only'], 1),
    ('A1,A2', 'Allen & Heath', 'dLive', 'Mixing console', 'Digital mixing system: a control surface plus a MixRack that does the processing.', 'Know where the MixRack lives: if it loses power, the console loses audio.', 'https://www.allen-heath.com/hardware/dlive-series/',
      'In an Allen & Heath dLive system, where does the audio processing happen?', array['In the control surface only','In the MixRack','In each speaker','In the wireless receivers'], 1),
    -- video (V1 + V2)
    ('V1,V2', 'Barco', 'E2', 'Screen switcher', 'Screen management system (presentation switcher) for multi-screen and widescreen shows, with layers, PIPs and blended outputs.', 'Save presets for every look the show needs and test them in preview.', 'https://www.barco.com/en/product/e2-gen-2',
      'What is a Barco E2 used for?', array['Recording video','Screen management and switching across multiple screens','Projector lamp control','Audio mixing'], 1),
    ('V1,V2', 'Blackmagic Design', 'ATEM', 'Production switcher', 'Live production switcher for cutting between cameras and sources, with transitions, keys and multiview.', 'Label every input on the multiview so the operator can find sources fast.', 'https://www.blackmagicdesign.com/products/atem',
      'What does an ATEM switcher do?', array['Converts HDMI to fiber','Switches live between cameras and sources with transitions','Records to tape','Controls lighting'], 1),
    ('V1,V2', 'Blackmagic Design', 'HyperDeck', 'Recorder', 'Video recorder and player that records to SSD or SD card. Often used to record the program feed or play back video.', 'Format the media and do a short test record before doors.', 'https://www.blackmagicdesign.com/products/hyperdeckstudio',
      'What is a HyperDeck mainly used for?', array['Recording and playing back video','Projecting images','Mixing audio','Splitting DMX'], 0),
    ('V1,V2', 'Decimator', 'MD-HX', 'Converter', 'Small converter that changes HDMI to SDI and SDI to HDMI, with scaling.', 'Set the output format on the unit to match the switcher.', 'https://decimator.com/Products/MiniConverters/MD-HX/MD-HX.html',
      'What does a Decimator MD-HX do?', array['Converts between HDMI and SDI (with scaling)','Amplifies speakers','Controls moving lights','Charges batteries'], 0),
    ('V1,V2', 'Barco', 'UDX', 'Projector', 'High-brightness laser-phosphor projector for large general session screens.', 'Use lens shift before keystone, and let the projector warm up before color-matching.', 'https://www.barco.com/en/product/udx-4k32',
      'What light source does a Barco UDX projector use?', array['Lamp (UHP bulb)','Laser phosphor','LED only','Xenon arc'], 1),
    ('V1,V2', 'Extron', 'DTP / HDBaseT extender', 'Extender', 'Transmitter and receiver pair that sends HDMI over one Cat6 cable for long runs.', 'Use solid-core shielded Cat6 and keep runs under about 100 m.', 'https://www.extron.com/product/dtphdmi4ktxrx',
      'An HDBaseT extender pair sends HDMI over what kind of cable?', array['Coax','Cat6 (twisted pair)','Speaker cable','USB'], 1),
    -- lighting (L1 + L2)
    ('L1,L2', 'MA Lighting', 'grandMA3', 'Lighting console', 'Lighting control console used for concerts and large corporate shows.', 'Save the show often and to a USB stick.', 'https://www.malighting.com/grandma3/',
      'What is a grandMA3?', array['A moving head fixture','A lighting control console','A DMX splitter','A hazer'], 1),
    ('L1,L2', 'ETC', 'Ion Xe', 'Lighting console', 'Lighting console in ETC''s Eos family, common in theaters and corporate events.', 'Patch fixtures by DMX address before you build cues.', 'https://www.etcconnect.com/Products/Consoles/Eos-Family/Ion-Xe/',
      'The ETC Ion Xe belongs to which console family?', array['Eos','grandMA','Avolites Titan','Hog'], 0),
    ('L1,L2', 'ETC', 'Source Four', 'Fixture', 'Ellipsoidal spotlight (leko) with shutters and a gobo slot. Common for front light and lecterns.', 'Use the shutters to keep light off screens.', 'https://www.etcconnect.com/Products/Lighting-Fixtures/Source-Four/',
      'What do the shutters on a Source Four do?', array['Change the color','Shape the edges of the beam','Dim the lamp','Move the fixture'], 1),
    ('L1,L2', 'Martin', 'MAC Aura', 'Fixture', 'LED wash moving head: pans, tilts, changes color and zoom from the console.', 'Keep clear of its full swing when it is live.', 'https://www.martin.com/en/products/mac-aura-xb',
      'What kind of fixture is a Martin MAC Aura?', array['A static uplight','An LED wash moving head','A follow spot','A strobe only'], 1),
    ('L1,L2', 'Chauvet', 'Freedom Par', 'Uplight', 'Battery-powered LED par with wireless DMX. Common for uplighting walls in ballrooms.', 'Charge them the night before and check the wireless link before doors.', 'https://www.chauvetdj.com/products/freedom-par-h9-ip/',
      'Why are battery uplights like the Chauvet Freedom Par popular in ballrooms?', array['They need no power cables or DMX cables','They are the brightest fixtures made','They replace the console','They only work outdoors'], 0),
    ('L1,L2', 'Doug Fleenor / ETC', 'DMX opto-splitter', 'Data', 'Splits one DMX line into several isolated outputs, so a fault on one run doesn''t take down the others.', 'Terminate the end of every output run.', null,
      'What does a DMX opto-splitter do?', array['Turns DMX into power','Splits one DMX line into several isolated outputs','Dims LEDs','Adds haze'], 1),
    -- general AV (GAV)
    ('GAV', 'Barco', 'ClickShare', 'Presentation', 'Wireless presentation system: presenters plug in a button (or use the app) to share their laptop screen.', 'Pair spare buttons with the base unit before the session.', 'https://www.barco.com/en/clickshare',
      'What does Barco ClickShare let presenters do?', array['Mix audio','Share their laptop screen wirelessly','Record the session','Control lights'], 1),
    ('GAV', 'Logitech', 'R800', 'Clicker', 'Wireless presenter (clicker) with a laser pointer and a USB receiver.', 'Keep the USB receiver in the laptop and carry spare AAA batteries.', 'https://www.logitech.com/en-us/products/presenters/r800-wireless-presenter.910-001350.html',
      'How does a Logitech R800 clicker connect to the laptop?', array['HDMI','A small USB receiver','Ethernet','It needs no connection'], 1),
    ('GAV', 'Shure', 'MX412', 'Microphone', 'Gooseneck condenser microphone for podiums and lecterns.', 'Turn on phantom power for this mic and aim it at the presenter''s mouth.', 'https://www.shure.com/en-US/products/microphones/mx412',
      'Does a Shure MX412 gooseneck need phantom power?', array['Yes, it is a condenser mic','No, it is dynamic','Only if wireless','Only outdoors'], 0),
    ('GAV', 'Mackie', 'ProFX', 'Mixer', 'Small analog mixer for breakout rooms: a few mics plus laptop audio to the room speakers.', 'Label each channel and set levels before the presenter arrives.', 'https://mackie.com/en/products/mixers/profxv3-series',
      'What is a Mackie ProFX in a breakout room?', array['A small mixer for mics and laptop audio','A projector','A wireless clicker','A camera'], 0),
    ('GAV', 'Da-Lite', 'Fast-Fold', 'Screen', 'Portable projection screen: a folding frame with a snap-on surface and legs.', 'Snap the surface on with the frame face down so it doesn''t touch the floor.', 'https://www.legrandav.com/products/da-lite/screens',
      'What is a Da-Lite Fast-Fold?', array['A portable projection screen','A cable ramp','A lighting truss','A mixer case'], 0),
    ('GAV', 'Extron', 'Presentation switcher', 'Switcher', 'Switches between laptops and other sources in a room and sends one picture to the projector.', 'Check every input with a laptop before the session.', 'https://www.extron.com/',
      'What does a presentation switcher in a breakout room do?', array['Chooses which source (like a laptop) goes to the screen','Mixes audio','Controls air conditioning','Charges batteries'], 0)
  ) as t(pos, brand, model, cat, descr, tips, url, q, opts, ans)
  loop
    select array_agg(p.id) into v_pos from public.av_positions p where p.active and p.acronym = any(string_to_array(r.pos, ','));
    insert into public.gear_items (brand, model, category, description, tips, manual_url) values (r.brand, r.model, r.cat, r.descr, r.tips, r.url) returning id into v_gid;
    insert into public.gear_item_positions (gear_id, position_id) select v_gid, x from unnest(v_pos) x;
    insert into public.gear_questions (gear_id, prompt, options, answer) values (v_gid, r.q, r.opts, r.ans);
  end loop;
end $seed$;
