-- Technician quiz (Kevin, Dec 6-7): one multiple-choice quiz per position. Passing marks the tech verified for
-- that position. Anyone can work before passing; companies see "Not yet evaluated" until they do.
-- First positions: A1, A2, V1, V2, L1, L2, GAV. Questions are DRAFTS for Kevin to review.
-- Rules: 10 questions, pass at 80%, after a fail you can retry in 24 hours. Answers never leave the database:
-- the app gets questions without answers and only the score comes back.

create table public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.av_positions(id) on delete cascade,
  sort int not null default 0,
  prompt text not null check (length(trim(prompt)) between 5 and 500),
  options text[] not null check (array_length(options, 1) between 2 and 6),
  answer smallint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (answer >= 0 and answer < array_length(options, 1))
);
create index quiz_questions_position on public.quiz_questions (position_id) where active;
alter table public.quiz_questions enable row level security;   -- no policies: only the functions below read it
revoke all on public.quiz_questions from anon, authenticated, public;

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  score int not null, total int not null, passed boolean not null,
  created_at timestamptz not null default now()
);
create index quiz_attempts_user on public.quiz_attempts (user_id, position_id, created_at desc);
create index quiz_attempts_position on public.quiz_attempts (position_id);
alter table public.quiz_attempts enable row level security;
create policy quiz_attempts_select on public.quiz_attempts for select to authenticated
  using (user_id = (select auth.uid()) or public.is_pilot_admin());
revoke all on public.quiz_attempts from anon, authenticated, public;
grant select on public.quiz_attempts to authenticated;

-- Who is verified for what. Visible to the same people who can see someone's positions.
create table public.tech_verifications (
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  verified_at timestamptz not null default now(),
  primary key (user_id, position_id)
);
create index tech_verifications_position on public.tech_verifications (position_id);
alter table public.tech_verifications enable row level security;
create policy tech_verifications_select on public.tech_verifications for select to authenticated
  using (user_id = (select auth.uid()) or public.is_pilot_admin()
    or exists (select 1 from public.profiles p where p.id = tech_verifications.user_id)
    or public.sees_discoverable(user_id));
revoke all on public.tech_verifications from anon, authenticated, public;
grant select on public.tech_verifications to authenticated;

-- Positions that have a quiz, with my status.
create or replace function public.quiz_overview()
returns table (position_id uuid, acronym text, title text, department text, questions int,
  passed_at timestamptz, last_score int, last_total int, last_at timestamptz, next_try timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.acronym, p.title, d.name, count(q.id)::int,
    v.verified_at, a.score, a.total, a.created_at,
    case when v.verified_at is null and a.passed is false and a.created_at > now() - interval '24 hours' then a.created_at + interval '24 hours' end
  from public.av_positions p
  join public.av_departments d on d.id = p.department_id
  join public.quiz_questions q on q.position_id = p.id and q.active
  left join public.tech_verifications v on v.position_id = p.id and v.user_id = auth.uid()
  left join lateral (select x.score, x.total, x.passed, x.created_at from public.quiz_attempts x
    where x.user_id = auth.uid() and x.position_id = p.id order by x.created_at desc limit 1) a on true
  where auth.uid() is not null
  group by p.id, p.acronym, p.title, d.name, d.display_order, p.display_order, v.verified_at, a.score, a.total, a.passed, a.created_at
  order by d.display_order, p.display_order, p.acronym;
$$;

create or replace function public.quiz_check_can_take(p_position uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_last public.quiz_attempts;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.quiz_questions where position_id = p_position and active) then raise exception 'There''s no quiz for that position yet'; end if;
  if exists (select 1 from public.tech_verifications where user_id = auth.uid() and position_id = p_position) then
    raise exception 'You already passed this one'; end if;
  select * into v_last from public.quiz_attempts where user_id = auth.uid() and position_id = p_position order by created_at desc limit 1;
  if found and not v_last.passed and v_last.created_at > now() - interval '24 hours' then
    raise exception 'You can try this quiz again after %', to_char((v_last.created_at + interval '24 hours') at time zone 'America/New_York', 'Mon DD at HH12:MI AM') || ' ET'; end if;
end $$;

-- The questions, without answers. Questions and their options come in a fresh order each time;
-- each option carries its stored index (i), which is what the app sends back.
create or replace function public.quiz_start(p_position uuid)
returns table (id uuid, prompt text, options jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.quiz_check_can_take(p_position);
  return query select q.id, q.prompt,
    (select jsonb_agg(jsonb_build_object('i', o.n - 1, 't', o.t) order by random()) from unnest(q.options) with ordinality as o(t, n))
  from public.quiz_questions q where q.position_id = p_position and q.active order by random();
end $$;

-- Grade it. p_answers: {"<question id>": <option index>, ...}. Unanswered counts as wrong.
create or replace function public.quiz_submit(p_position uuid, p_answers jsonb)
returns table (score int, total int, passed boolean)
language plpgsql security definer set search_path = '' as $$
declare v_score int; v_total int; v_pass boolean;
begin
  perform public.quiz_check_can_take(p_position);
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'Bad answers'; end if;
  select count(*)::int, count(*) filter (where (p_answers ->> q.id::text) ~ '^\d$' and (p_answers ->> q.id::text)::int = q.answer)::int
    into v_total, v_score from public.quiz_questions q where q.position_id = p_position and q.active;
  v_pass := v_score >= ceil(v_total * 0.8);
  insert into public.quiz_attempts (user_id, position_id, score, total, passed) values (auth.uid(), p_position, v_score, v_total, v_pass);
  if v_pass then
    insert into public.tech_verifications (user_id, position_id) values (auth.uid(), p_position) on conflict do nothing;
  end if;
  return query select v_score, v_total, v_pass;
end $$;

-- MyAVSpace admins review the question bank (with answers).
create or replace function public.quiz_bank()
returns table (position_acronym text, sort int, prompt text, options text[], answer smallint, active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can see the answers'; end if;
  return query select p.acronym, q.sort, q.prompt, q.options, q.answer, q.active
    from public.quiz_questions q join public.av_positions p on p.id = q.position_id order by p.acronym, q.sort;
end $$;

revoke all on function public.quiz_overview(), public.quiz_check_can_take(uuid), public.quiz_start(uuid), public.quiz_submit(uuid, jsonb), public.quiz_bank() from public, anon;
grant execute on function public.quiz_overview(), public.quiz_start(uuid), public.quiz_submit(uuid, jsonb), public.quiz_bank() to authenticated;

-- ---------- draft questions (answer = index of the correct option, 0-based) ----------
insert into public.quiz_questions (position_id, sort, prompt, options, answer)
select p.id, v.sort, v.prompt, v.options, v.answer
from (values
-- A1: Lead Audio Engineer
('A1', 1, 'A presenter''s lav starts to ring (feedback) during the general session. What do you do first?',
  array['Turn up the main mix so the room drowns it out','Pull that channel down, then notch the ringing frequency with EQ','Mute the whole system until the session ends','Ask the presenter to speak louder'], 1),
('A1', 2, 'What voltage is standard phantom power?', array['+9 V','+12 V','+24 V','+48 V'], 3),
('A1', 3, 'What is the goal of gain staging?', array['Make every channel the same volume','Get a strong signal at each stage without clipping, leaving headroom','Push the preamps as hot as they go','Keep all faders at unity'], 1),
('A1', 4, 'Why are balanced (XLR) lines preferred for long runs?', array['They carry more power to the speakers','They cancel noise picked up along the cable','They need no ground','They are cheaper than unbalanced cable'], 1),
('A1', 5, 'In the US, which wireless mic range has been off-limits since July 2020?', array['470-608 MHz','617-652 MHz and 663-698 MHz','902-928 MHz','1.9 GHz DECT band'], 1),
('A1', 6, 'A remote presenter joins by video call. What do you send them so they don''t hear themselves echo?', array['The full program mix','A mix-minus: program audio without their own voice','Only the room ambience mics','Nothing; they mute their speakers'], 1),
('A1', 7, 'Delay speakers sit about 50 feet from the main PA. Roughly how much delay do they need?', array['About 5 ms','About 45-50 ms','About 150 ms','About 500 ms'], 1),
('A1', 8, 'What does a high-pass filter on a vocal channel do?', array['Cuts low rumble and handling noise below the cutoff','Boosts the high frequencies','Stops the mic from feeding back','Compresses loud words'], 0),
('A1', 9, 'What is a line check?', array['Checking the power lines into the ballroom','Confirming every input reaches the console and every output works, before sound check','Walking the cable runs for trip hazards','Measuring the room with a test mic'], 1),
('A1', 10, 'Two handheld mics are open on stage and the sound gets thin and hollow. What is the likely cause?', array['Low batteries','Comb filtering from two mics picking up the same voice','Phantom power is off','The amps are overheating'], 1),
-- A2: Audio Technician
('A2', 1, 'How should you coil a mic cable?', array['Around your elbow','Over-under, so it lays out without kinks','Tightly around the connector','Any way, as long as it is fast'], 1),
('A2', 2, 'Where does a lav mic usually go?', array['Clipped to the belt','Center of the chest, about 6-8 inches below the chin, away from jewelry','On the collar right under the chin','Inside the jacket pocket'], 1),
('A2', 3, 'What do you check before handing a wireless pack to a presenter?', array['Only that it turns on','Fresh batteries, right channel, mute off, and a quick test','That it matches their outfit','Nothing; the A1 checks it'], 1),
('A2', 4, 'A presenter''s pack shows low battery mid-session. Best move?', array['Walk on stage and swap it right away','Tell the A1 on comms and have a fresh pack ready to swap at the next break','Turn the pack off to save power','Ignore it; it usually lasts'], 1),
('A2', 5, 'On an XLR cable, what does pin 1 carry?', array['Hot signal','Cold signal','Shield / ground','Phantom power only'], 2),
('A2', 6, 'What are Speakon connectors normally used for?', array['Mic lines','Amplifier-to-passive-speaker connections','Network data','Intercom'], 1),
('A2', 7, 'What does a DI box do?', array['Adds reverb','Turns an unbalanced instrument or laptop signal into a balanced mic-level signal','Splits power to the stage','Boosts speaker level'], 1),
('A2', 8, 'A laptop on stage causes a hum in the PA. What is the safe fix?', array['Break off the ground pin on its power plug','Use a DI or isolator with a ground lift','Turn the PA up so the hum is less noticeable','Unplug the speaker'], 1),
('A2', 9, 'How far from the mouth should a presenter hold a handheld mic?', array['About 2-4 inches, pointed at the mouth','At arm''s length','Touching the lips, pointed at the ceiling','Down at chest level'], 0),
('A2', 10, 'The A1 says on comms "Mic 3 is hot". What does that mean?', array['Mic 3 is overheating','Mic 3 is live / unmuted','Mic 3 is too loud','Mic 3 needs batteries'], 1),
-- V1: Lead Video Engineer
('V1', 1, 'What resolution is 1080p?', array['1280 x 720','1920 x 1080','2560 x 1440','3840 x 2160'], 1),
('V1', 2, 'What is EDID?', array['A video cable type','Information a display sends to the source about the formats it supports','A projector lamp setting','An audio delay setting'], 1),
('V1', 3, 'A presenter''s protected video shows black through the switcher, but slides work. Most likely cause?', array['HDCP copy protection','A blown projector lamp','Wrong aspect ratio','Low laptop battery'], 0),
('V1', 4, 'What frame rate is standard for video in North America?', array['25 / 50','29.97 / 59.94','24 only','30 / 60 exactly, never fractional'], 1),
('V1', 5, 'How is projector brightness rated?', array['Watts','Nits per screen','ANSI lumens','Kelvin'], 2),
('V1', 6, 'You show 4:3 content on a 16:9 screen without stretching it. What is that called?', array['Letterbox','Pillarbox','Overscan','Keystone'], 1),
('V1', 7, 'Why is SDI used for camera runs instead of HDMI?', array['It carries 4K only','It runs much longer distances and uses locking BNC connectors','It is wireless','It needs no cable'], 1),
('V1', 8, 'On a switcher, what is the difference between preview and program?', array['They are the same output','Preview is the next shot you set up; program is what the audience sees','Program is the rehearsal feed','Preview goes to the recorder only'], 1),
('V1', 9, 'What are downstage confidence monitors for?', array['Showing the audience a backup image','Letting presenters see their slides and timer without turning to the screen','Monitoring audio levels','Lighting cues'], 1),
('V1', 10, 'What is edge blending?', array['Softening the edges of a slide','Overlapping two or more projectors to make one seamless wide image','Cropping a camera shot','Mixing two audio feeds'], 1),
-- V2: Video Technician
('V2', 1, 'About how long can a standard passive HDMI cable run reliably?', array['About 15 m (50 ft)','About 100 m (328 ft)','About 300 m','Any length'], 0),
('V2', 2, 'What does HDBaseT let you do?', array['Send video over Cat6 up to about 100 m','Send video over the air','Power a projector over HDMI','Record to a USB stick'], 0),
('V2', 3, 'A presenter''s laptop shows nothing on screen. What is the first thing to check?', array['Reboot the switcher','Cable seated and laptop set to duplicate or extend its display','Swap the projector','Call the V1 before touching anything'], 1),
('V2', 4, 'On Windows, which shortcut opens the display mode (duplicate / extend)?', array['Ctrl + Alt + Del','Windows key + P','Alt + Tab','Windows key + D'], 1),
('V2', 5, 'Why set white balance on a camera?', array['To make it brighter','So white looks white under the room''s light','To focus faster','To reduce noise in the audio'], 1),
('V2', 6, 'Which connector is used on SDI cables?', array['HDMI','BNC','RJ45','Speakon'], 1),
('V2', 7, 'Why use lens shift instead of keystone correction when you can?', array['Keystone is digital and softens the image; lens shift keeps full resolution','Lens shift is brighter','Keystone works only on 4:3','There is no difference'], 0),
('V2', 8, 'What tape should you use to tape cables down on carpet?', array['Duct tape','Gaff tape','Electrical tape','Packing tape'], 1),
('V2', 9, 'What does a scaler do?', array['Weighs equipment','Converts a video signal to the resolution the display needs','Adds subtitles','Boosts audio'], 1),
('V2', 10, 'To record the general session with sound, where does the audio usually come from?', array['The camera''s built-in mic','A feed from the audio console','The laptop speakers','The projector'], 1),
-- L1: Lead Lighting Technician
('L1', 1, 'How many channels are in one DMX universe?', array['128','256','512','1024'], 2),
('L1', 2, 'What goes at the end of a DMX chain?', array['Nothing','A terminator','A splitter','A dimmer'], 1),
('L1', 3, 'Which cable should DMX run on?', array['Any mic cable','120-ohm data cable','Speaker cable','Coax'], 1),
('L1', 4, 'What color temperatures are tungsten and daylight?', array['2000 K and 4000 K','3200 K and 5600 K','5600 K and 3200 K','6500 K and 9000 K'], 1),
('L1', 5, 'What is a typical front-light angle for a presenter on stage?', array['Straight on at eye level','About 45 degrees up and 45 degrees to each side','Straight down from above','From the floor'], 1),
('L1', 6, 'What are Art-Net and sACN?', array['Fixture brands','Ways to send DMX over Ethernet','Haze fluids','Gel colors'], 1),
('L1', 7, 'LED fixtures flicker on the cameras. What is the usual fix?', array['Add haze','Raise the fixture refresh rate or adjust the camera shutter','Turn the LEDs to full','Use longer DMX cables'], 1),
('L1', 8, 'Following the 80% rule, how many 300 W fixtures can go on one 20 A, 120 V circuit?', array['4','6','8','10'], 1),
('L1', 9, 'Why must you check with the venue before using haze in a hotel ballroom?', array['It stains the carpet','It can set off smoke detectors and may need a fire watch','It is too expensive','It dims the projectors'], 1),
('L1', 10, 'What is uplighting?', array['Fixtures on the floor at the walls, aimed up to wash them','Lights hung from the ceiling','The follow spot','Stage front light'], 0),
-- L2: Lighting Technician
('L2', 1, 'What must every hung fixture have besides its clamp?', array['A gel frame','A safety cable','A barn door','A DMX terminator'], 1),
('L2', 2, 'What does setting a fixture''s DMX address do?', array['Sets its brightness','Matches it to the channels the console has it patched on','Changes its color','Turns on wireless'], 1),
('L2', 3, 'A fixture uses 16 channels and starts at address 1. Where should the next fixture start?', array['2','16','17','33'], 2),
('L2', 4, 'Truss is being raised. Where should you be?', array['Under it to guide it','Clear of it, never underneath','On the truss','Holding the chain'], 1),
('L2', 5, 'What does focusing a light mean?', array['Cleaning the lens','Aiming it and setting its size and shape where the designer wants','Changing the gel','Turning it on'], 1),
('L2', 6, 'What does a CTO gel do to light?', array['Makes it cooler (bluer)','Makes it warmer (more orange)','Makes it brighter','Makes it softer only'], 1),
('L2', 7, 'With an extension ladder, how far out should the base be?', array['1 foot out for every 4 feet of height','Right against the wall','Half the height','As far as it reaches'], 0),
('L2', 8, 'What is a moving head fixture?', array['A fixture on a motorized truss','A fixture that pans and tilts on its own by remote control','A handheld light','A light that moves when bumped'], 1),
('L2', 9, 'Before touching a fixture that was just running, what should you do?', array['Nothing','Let it cool and wear gloves','Spray it with water','Unplug the whole circuit'], 1),
('L2', 10, 'A breaker keeps tripping as you add fixtures. What do you do?', array['Tape the breaker on','Move some fixtures to another circuit and tell the L1','Use a bigger breaker','Keep resetting it'], 1),
-- GAV: General AV Technician (breakouts)
('GAV', 1, 'Before a breakout session starts, what do you check first?', array['The coffee service','Presenter laptop on screen, mic working, clicker working','Only the projector','The room temperature'], 1),
('GAV', 2, 'The clicker won''t advance slides. What do you check?', array['Replace the projector','Receiver plugged in, batteries, and PowerPoint is the active window','Restart the venue Wi-Fi','Turn up the mic'], 1),
('GAV', 3, 'How should a presenter use a gooseneck podium mic?', array['Pointed at their mouth, about 6-12 inches away','Pointed at the audience','Pushed all the way down','Touching their chin'], 0),
('GAV', 4, 'The podium mic squeals (feeds back). Quick fix?', array['Turn it up','Lower the level and make sure the mic isn''t aimed at a speaker','Unplug the speaker','Ask the presenter to step closer to the speaker'], 1),
('GAV', 5, 'Between sessions in a breakout, what is the reset?', array['Leave everything as is','Fresh batteries, close the last deck, load the next one, test mic and screen','Turn everything off','Only straighten the chairs'], 1),
('GAV', 6, 'How do you secure cables across a walkway?', array['Leave them loose','Gaff tape or a cable ramp','Duct tape','Hide them under the rug'], 1),
('GAV', 7, 'A presenter wants to play a video with sound from their laptop. What do you do?', array['Hold a mic to the laptop speaker','Get the laptop audio into the room mixer (HDMI or a cable) and test it before the session','Tell them sound isn''t possible','Turn up the laptop volume only'], 1),
('GAV', 8, 'What should you do with an audience Q&A wireless mic when it isn''t in use?', array['Leave it on in the aisle','Mute it','Turn the battery off and on','Pass it around'], 1),
('GAV', 9, 'A presenter shows up with a USB-C laptop and no adapter. Best answer?', array['Tell them they can''t present','Have USB-C to HDMI adapters in your kit','Email the slides to yourself','Use the venue''s computer without asking'], 1),
('GAV', 10, 'The projected image is a trapezoid instead of a rectangle. What helps first?', array['Fix the projector''s position or lens shift, then fine-tune','Change the laptop resolution','Turn the projector off and on','Lower the screen'], 0)
) as v(acr, sort, prompt, options, answer)
join public.av_positions p on p.acronym = v.acr and p.active;
