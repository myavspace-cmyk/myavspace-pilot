-- Freelancer / AV technician profile redesign.
-- Extends the existing profiles row (no second profile record) and reuses positions, quiz verifications, hands-on
-- evaluations, certifications, offers (the calendar) and the moderation/support system. New: experience, portfolio,
-- availability dates, crew reviews from completed bookings, profile settings for MAVS admins.
-- All access goes through SECURITY DEFINER functions; new tables have RLS on and no grants.

create table if not exists public.rollback_profile_redesign (name text primary key, def text, saved_at timestamptz default now());
alter table public.rollback_profile_redesign enable row level security;
insert into public.rollback_profile_redesign (name, def) values
  ('admin_moderate', pg_get_functiondef('public.admin_moderate(text,uuid,boolean,text,uuid)'::regprocedure)),
  ('run_due_admin_jobs', pg_get_functiondef('public.run_due_admin_jobs()'::regprocedure))
on conflict (name) do nothing;

-- ---------- profile fields (same row) ----------
alter table public.profiles
  add column if not exists slug text,
  add column if not exists state text,
  add column if not exists years_experience int check (years_experience between 0 and 70),
  add column if not exists languages text[] not null default '{}',
  add column if not exists work_authorized boolean,
  add column if not exists website text,
  add column if not exists avatar_path text, add column if not exists avatar_pos text not null default '50% 50%',
  add column if not exists cover_path text,  add column if not exists cover_pos text not null default '50% 50%',
  add column if not exists resume_path text, add column if not exists resume_name text,
  add column if not exists travel_ready text check (travel_ready in ('local_only','regional','national','international')),
  add column if not exists travel_radius_mi int check (travel_radius_mi between 0 and 5000),
  add column if not exists service_areas text[] not null default '{}',
  add column if not exists availability_status text check (availability_status in ('available','limited','unavailable')),
  add column if not exists avail_weekdays int[] not null default '{}',
  add column if not exists pref_shifts text[] not null default '{}',
  add column if not exists day_rate numeric check (day_rate >= 0), add column if not exists hourly_rate numeric check (hourly_rate >= 0),
  add column if not exists privacy jsonb not null default '{"visibility":"members","email":false,"phone":false,"rates":false,"availability":true,"experience":true,"portfolio":true,"reviews":true}',
  -- set only by MAVS admins
  add column if not exists account_verified_at timestamptz, add column if not exists account_verified_by uuid,
  add column if not exists background_check text not null default 'none' check (background_check in ('none','pending','passed')),
  add column if not exists background_checked_at timestamptz,
  add column if not exists visibility_cap text check (visibility_cap in ('members','hidden')),
  add column if not exists moderated_at timestamptz, add column if not exists moderated_reason text, add column if not exists moderated_by uuid;
create unique index if not exists profiles_slug_key on public.profiles (slug) where slug is not null;

alter table public.av_certifications add column if not exists category text not null default 'Other';
update public.av_certifications set category = case
  when name ~* '(osha|first aid|cpr|aed|fall|safety)' then 'Safety'
  when name ~* '(forklift|lift|mewp|aerial|rigging|etcp)' then 'Equipment & rigging'
  when name ~* '(dante|avnu|network|cts|avixa)' then 'Audio, video & networking'
  else 'Other' end where category = 'Other';

-- ---------- settings ----------
create table if not exists public.profile_config (
  id int primary key default 1 check (id = 1),
  default_cover text,
  required_fields text[] not null default '{full_name,preferred_position,city}',
  completion_items text[] not null default '{photo,professional,about,preferred,skills,experience,portfolio,availability,service_area}',
  paid_features text[] not null default '{}',
  free_portfolio_limit int not null default 12 check (free_portfolio_limit between 0 and 200),
  updated_at timestamptz not null default now(), updated_by uuid);
insert into public.profile_config (id) values (1) on conflict do nothing;
alter table public.profile_config enable row level security;

-- ---------- experience ----------
create table if not exists public.profile_experience (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'employer' check (kind in ('employer','freelance','corporate','concert','festival','broadcast','touring','other')),
  title text not null check (length(title) between 2 and 120),
  company text check (length(company) <= 120),
  location text check (length(location) <= 120),
  start_on date, end_on date, current boolean not null default false,
  description text check (length(description) <= 2000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_on is null or start_on is null or end_on >= start_on));
create index if not exists profile_experience_user on public.profile_experience (user_id);
alter table public.profile_experience enable row level security;

-- ---------- portfolio ----------
create table if not exists public.profile_portfolio (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(title) between 2 and 120),
  description text check (length(description) <= 1500),
  category text check (category in ('corporate','concert','festival','broadcast','touring','theater','worship','sports','conference','other')),
  positions text[] not null default '{}',
  equipment text check (length(equipment) <= 400),
  project_on date,
  client text check (length(client) <= 120), hide_client boolean not null default true,
  media_path text, media_kind text check (media_kind in ('image','video')),
  link_url text check (link_url ~* '^https://'),
  featured boolean not null default false, sort int not null default 0,
  moderated_at timestamptz, moderated_reason text, moderated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists profile_portfolio_user on public.profile_portfolio (user_id, sort);
alter table public.profile_portfolio enable row level security;

-- ---------- availability dates (the booking calendar itself stays in offers) ----------
create table if not exists public.profile_availability (
  user_id uuid not null references public.profiles(id) on delete cascade,
  on_date date not null,
  kind text not null check (kind in ('available','limited','unavailable')),
  note text check (length(note) <= 200),   -- private to the technician
  updated_at timestamptz not null default now(),
  primary key (user_id, on_date));
alter table public.profile_availability enable row level security;

-- ---------- crew reviews from completed bookings ----------
create table if not exists public.crew_reviews (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  freelancer_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid not null, reviewer_org uuid not null references public.orgs(id) on delete cascade,
  technical smallint not null check (technical between 1 and 5), professionalism smallint not null check (professionalism between 1 and 5),
  punctuality smallint not null check (punctuality between 1 and 5), communication smallint not null check (communication between 1 and 5),
  teamwork smallint not null check (teamwork between 1 and 5), reliability smallint not null check (reliability between 1 and 5),
  comment text check (length(comment) <= 1500),
  moderated_at timestamptz, moderated_reason text, moderated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (offer_id, reviewer_org));
create index if not exists crew_reviews_freelancer on public.crew_reviews (freelancer_id);
alter table public.crew_reviews enable row level security;

do $$ declare t text; begin
  foreach t in array array['profile_config','profile_portfolio','crew_reviews','av_certifications'] loop
    execute format('drop trigger if exists audit_admin_change on public.%I', t);
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;

-- ---------- storage: profile pictures, covers, portfolio media, résumés ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-media', 'profile-media', true, 52428800,
  array['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists profile_media_insert on storage.objects;
drop policy if exists profile_media_update on storage.objects;
drop policy if exists profile_media_delete on storage.objects;
create policy profile_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-media' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy profile_media_update on storage.objects for update to authenticated
  using (bucket_id = 'profile-media' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy profile_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'profile-media' and (split_part(name, '/', 1) = (select auth.uid())::text or public.admin_can('moderation')));

-- ---------- helpers ----------
create or replace function public.pro_paid(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not public.viewer_sees_ads(p_user) $$;

create or replace function public.pro_feature_ok(p_user uuid, p_feature text) returns boolean language sql stable security definer set search_path = '' as $$
  select not coalesce((select p_feature = any (c.paid_features) from public.profile_config c where c.id = 1), false) or public.pro_paid(p_user) $$;

create or replace function public.pro_ensure_slug(p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s text; base text; n int := 1;
begin
  select slug into s from public.profiles where id = p_user;
  if s is not null then return s; end if;
  select trim(both '-' from regexp_replace(lower(coalesce(full_name, '')), '[^a-z0-9]+', '-', 'g')) into base from public.profiles where id = p_user;
  base := left(coalesce(nullif(base, ''), 'av-pro'), 40);
  if length(base) < 3 then base := base || '-pro'; end if;
  s := base;
  while exists (select 1 from public.profiles where slug = s) loop n := n + 1; s := base || '-' || n; end loop;
  update public.profiles set slug = s where id = p_user;
  return s;
end $$;

create or replace function public.pro_missing_required(p_user uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(f), '{}') from unnest((select required_fields from public.profile_config where id = 1)) f, public.profiles p
  where p.id = p_user and not case f
    when 'full_name' then length(trim(coalesce(p.full_name, ''))) >= 2
    when 'photo' then p.avatar_path is not null
    when 'preferred_position' then exists (select 1 from public.user_positions u where u.user_id = p_user and u.is_preferred and u.removed_at is null)
    when 'city' then length(trim(coalesce(p.city, ''))) >= 2
    when 'about' then length(trim(coalesce(p.bio, ''))) >= 40
    when 'years_experience' then p.years_experience is not null
    when 'service_area' then cardinality(p.service_areas) > 0
    else true end $$;

create or replace function public.pro_completion(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with p as (select * from public.profiles where id = p_user),
  items as (
    select i, case i
      when 'photo' then (select avatar_path is not null from p)
      when 'professional' then (select length(trim(coalesce(city, ''))) >= 2 and years_experience is not null from p)
      when 'about' then (select length(trim(coalesce(bio, ''))) >= 40 from p)
      when 'preferred' then exists (select 1 from public.user_positions u where u.user_id = p_user and u.is_preferred and u.removed_at is null)
      when 'skills' then exists (select 1 from public.user_skills s where s.user_id = p_user and s.removed_at is null)
                      or (select count(*) from public.user_positions u where u.user_id = p_user and u.removed_at is null) >= 2
      when 'experience' then exists (select 1 from public.profile_experience e where e.user_id = p_user)
      when 'portfolio' then exists (select 1 from public.profile_portfolio x where x.user_id = p_user and x.moderated_at is null)
      when 'availability' then (select availability_status is not null from p)
      when 'service_area' then (select cardinality(service_areas) > 0 or travel_radius_mi is not null from p)
    end as done, ord
    from unnest((select completion_items from public.profile_config where id = 1)) with ordinality as t(i, ord))
  select jsonb_build_object('pct', coalesce(round(100.0 * count(*) filter (where done) / nullif(count(*), 0))::int, 0),
    'items', coalesce(jsonb_agg(jsonb_build_object('key', i, 'done', coalesce(done, false)) order by ord), '[]'))
  from items $$;

-- ---------- owner edits ----------
create or replace function public.pro_update(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); arr text[];
begin
  if u is null then raise exception 'Sign in first'; end if;
  perform public.pro_ensure_slug(u);
  if p ? 'state' then update public.profiles set state = nullif(left(trim(p->>'state'), 40), '') where id = u; end if;
  if p ? 'years_experience' then update public.profiles set years_experience = nullif(p->>'years_experience', '')::int where id = u; end if;
  if p ? 'languages' then
    select coalesce(array_agg(distinct left(trim(x), 40)) filter (where trim(x) <> ''), '{}') into arr from jsonb_array_elements_text(p->'languages') x;
    if cardinality(arr) > 12 then raise exception 'List up to 12 languages'; end if;
    update public.profiles set languages = arr where id = u; end if;
  if p ? 'work_authorized' then update public.profiles set work_authorized = nullif(p->>'work_authorized', '')::boolean where id = u; end if;
  if p ? 'website' then
    if coalesce(p->>'website', '') <> '' and (p->>'website') !~* '^https://[^\s]{3,300}$' then raise exception 'Website links must start with https://'; end if;
    update public.profiles set website = nullif(p->>'website', '') where id = u; end if;
  if p ? 'travel_ready' then update public.profiles set travel_ready = nullif(p->>'travel_ready', '') where id = u; end if;
  if p ? 'travel_radius_mi' then update public.profiles set travel_radius_mi = nullif(p->>'travel_radius_mi', '')::int where id = u; end if;
  if p ? 'service_areas' then
    select coalesce(array_agg(distinct left(trim(x), 60)) filter (where trim(x) <> ''), '{}') into arr from jsonb_array_elements_text(p->'service_areas') x;
    if cardinality(arr) > 20 then raise exception 'List up to 20 service areas'; end if;
    update public.profiles set service_areas = arr where id = u; end if;
  if p ? 'availability_status' then update public.profiles set availability_status = nullif(p->>'availability_status', '') where id = u; end if;
  if p ? 'avail_weekdays' then
    update public.profiles set avail_weekdays = coalesce((select array_agg(distinct x::int order by x::int) from jsonb_array_elements_text(p->'avail_weekdays') x where x ~ '^[0-6]$'), '{}') where id = u; end if;
  if p ? 'pref_shifts' then
    update public.profiles set pref_shifts = coalesce((select array_agg(distinct x) from jsonb_array_elements_text(p->'pref_shifts') x where x in ('day','evening','overnight','weekend')), '{}') where id = u; end if;
  if p ? 'day_rate' then update public.profiles set day_rate = nullif(p->>'day_rate', '')::numeric where id = u; end if;
  if p ? 'hourly_rate' then update public.profiles set hourly_rate = nullif(p->>'hourly_rate', '')::numeric where id = u; end if;
exception when invalid_text_representation then raise exception 'Check the numbers you entered';
end $$;

-- p_kind: avatar, cover, resume. p_path must sit in the caller's own folder of the profile-media bucket.
create or replace function public.pro_set_media(p_kind text, p_path text, p_pos text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Sign in first'; end if;
  if p_path is not null and (split_part(p_path, '/', 1) <> u::text or p_path ~ '\.\.') then raise exception 'That file isn''t yours'; end if;
  if p_pos is not null and p_pos !~ '^\d{1,3}% \d{1,3}%$' then raise exception 'Bad position'; end if;
  if p_kind = 'avatar' then update public.profiles set avatar_path = coalesce(p_path, case when p_pos is null then null else avatar_path end), avatar_pos = coalesce(p_pos, avatar_pos) where id = u;
  elsif p_kind = 'cover' then update public.profiles set cover_path = coalesce(p_path, case when p_pos is null then null else cover_path end), cover_pos = coalesce(p_pos, cover_pos) where id = u;
  elsif p_kind = 'resume' then
    if p_path is not null and p_path !~* '\.pdf$' then raise exception 'Upload your résumé as a PDF'; end if;
    update public.profiles set resume_path = p_path, resume_name = case when p_path is null then null else left(coalesce(p_name, 'Resume.pdf'), 120) end where id = u;
  else raise exception 'Unknown picture'; end if;
end $$;

create or replace function public.pro_set_privacy(p jsonb) returns text[] language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); cur jsonb; vis text; cap text; missing text[]; k text;
begin
  if u is null then raise exception 'Sign in first'; end if;
  select privacy, visibility_cap into cur, cap from public.profiles where id = u;
  foreach k in array array['email','phone','rates','availability','experience','portfolio','reviews'] loop
    if p ? k then cur := jsonb_set(cur, array[k], to_jsonb(coalesce((p->>k)::boolean, false))); end if;
  end loop;
  if p ? 'visibility' then
    vis := p->>'visibility';
    if vis not in ('public','members','hidden') then raise exception 'Unknown visibility'; end if;
    if vis = 'public' and not public.pro_feature_ok(u, 'public_link') then raise exception 'A public link is part of the paid plans'; end if;
    if cap = 'hidden' and vis <> 'hidden' then raise exception 'MyAVSpace has limited who can see your profile. Contact support to change it'; end if;
    if cap = 'members' and vis = 'public' then raise exception 'MyAVSpace has limited your profile to signed-in members'; end if;
    if vis <> 'hidden' then
      missing := public.pro_missing_required(u);
      if cardinality(missing) > 0 then raise exception 'Fill in % before others can see your profile', array_to_string(missing, ', '); end if;
    end if;
    cur := jsonb_set(cur, '{visibility}', to_jsonb(vis));
  end if;
  update public.profiles set privacy = cur where id = u;
  return public.pro_missing_required(u);
end $$;

create or replace function public.pro_set_slug(p_slug text) returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); s text := lower(trim(p_slug));
begin
  if u is null then raise exception 'Sign in first'; end if;
  if s !~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' then raise exception 'Use 3–40 lowercase letters, numbers or dashes'; end if;
  if s in ('admin','login','signup','settings','profile','mavs','myavspace','support','help','api','edit','new','me') then raise exception 'That link is reserved'; end if;
  if exists (select 1 from public.profiles where slug = s and id <> u) then raise exception 'That link is taken'; end if;
  update public.profiles set slug = s where id = u;
  return s;
end $$;

create or replace function public.pro_experience_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); rid uuid;
begin
  if u is null then raise exception 'Sign in first'; end if;
  if p_id is null then
    if (select count(*) from public.profile_experience where user_id = u) >= 60 then raise exception 'Up to 60 experience entries'; end if;
    insert into public.profile_experience (user_id, kind, title, company, location, start_on, end_on, current, description)
    values (u, coalesce(nullif(p->>'kind', ''), 'employer'), trim(p->>'title'), nullif(trim(p->>'company'), ''), nullif(trim(p->>'location'), ''),
      nullif(p->>'start_on', '')::date, case when (p->>'current')::boolean then null else nullif(p->>'end_on', '')::date end,
      coalesce((p->>'current')::boolean, false), nullif(trim(p->>'description'), '')) returning id into rid;
  else
    update public.profile_experience set kind = coalesce(nullif(p->>'kind', ''), 'employer'), title = trim(p->>'title'), company = nullif(trim(p->>'company'), ''),
      location = nullif(trim(p->>'location'), ''), start_on = nullif(p->>'start_on', '')::date,
      end_on = case when (p->>'current')::boolean then null else nullif(p->>'end_on', '')::date end, current = coalesce((p->>'current')::boolean, false),
      description = nullif(trim(p->>'description'), ''), updated_at = now()
    where id = p_id and user_id = u returning id into rid;
    if rid is null then raise exception 'Entry not found'; end if;
  end if;
  return rid;
exception
  when check_violation then raise exception 'Check the title (2–120 characters) and that the end date is after the start date';
  when invalid_datetime_format or datetime_field_overflow then raise exception 'Check the dates';
end $$;

create or replace function public.pro_experience_delete(p_id uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.profile_experience where id = p_id and user_id = auth.uid() $$;

create or replace function public.pro_portfolio_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); rid uuid; lim int; path text := nullif(p->>'media_path', ''); kind text := nullif(p->>'media_kind', '');
  pos text[] := coalesce((select array_agg(left(trim(x), 60)) from jsonb_array_elements_text(coalesce(p->'positions', '[]')) x where trim(x) <> ''), '{}');
begin
  if u is null then raise exception 'Sign in first'; end if;
  if path is not null and (split_part(path, '/', 1) <> u::text or path ~ '\.\.') then raise exception 'That file isn''t yours'; end if;
  if kind = 'video' and not public.pro_feature_ok(u, 'portfolio_video') then raise exception 'Video uploads are part of the paid plans'; end if;
  if p_id is null then
    select free_portfolio_limit into lim from public.profile_config where id = 1;
    if not public.pro_paid(u) and (select count(*) from public.profile_portfolio where user_id = u) >= lim then
      raise exception 'Free profiles can show up to % portfolio projects', lim; end if;
    if (select count(*) from public.profile_portfolio where user_id = u) >= 200 then raise exception 'Up to 200 projects'; end if;
    insert into public.profile_portfolio (user_id, title, description, category, positions, equipment, project_on, client, hide_client, media_path, media_kind, link_url, sort)
    values (u, trim(p->>'title'), nullif(trim(p->>'description'), ''), nullif(p->>'category', ''), pos, nullif(trim(p->>'equipment'), ''),
      nullif(p->>'project_on', '')::date, nullif(trim(p->>'client'), ''), coalesce((p->>'hide_client')::boolean, true), path, case when path is null then null else coalesce(kind, 'image') end,
      nullif(trim(p->>'link_url'), ''), coalesce((select max(sort) + 1 from public.profile_portfolio where user_id = u), 0)) returning id into rid;
  else
    update public.profile_portfolio set title = trim(p->>'title'), description = nullif(trim(p->>'description'), ''), category = nullif(p->>'category', ''),
      positions = pos, equipment = nullif(trim(p->>'equipment'), ''), project_on = nullif(p->>'project_on', '')::date, client = nullif(trim(p->>'client'), ''),
      hide_client = coalesce((p->>'hide_client')::boolean, true),
      media_path = case when p ? 'media_path' then path else media_path end,
      media_kind = case when p ? 'media_path' then (case when path is null then null else coalesce(kind, 'image') end) else media_kind end,
      link_url = nullif(trim(p->>'link_url'), ''), updated_at = now()
    where id = p_id and user_id = u returning id into rid;
    if rid is null then raise exception 'Project not found'; end if;
  end if;
  return rid;
exception
  when check_violation then raise exception 'Check the title (2–120 characters), the category, and that links start with https://';
  when invalid_datetime_format then raise exception 'Check the project date';
end $$;

create or replace function public.pro_portfolio_action(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); r public.profile_portfolio; other public.profile_portfolio;
begin
  select * into r from public.profile_portfolio where id = p_id and user_id = u;
  if r.id is null then raise exception 'Project not found'; end if;
  if p_action = 'delete' then delete from public.profile_portfolio where id = p_id;
  elsif p_action in ('feature','unfeature') then
    if p_action = 'feature' and (select count(*) from public.profile_portfolio where user_id = u and featured) >= 4 then raise exception 'Feature up to 4 projects'; end if;
    update public.profile_portfolio set featured = (p_action = 'feature') where id = p_id;
  elsif p_action in ('up','down') then
    select * into other from public.profile_portfolio where user_id = u and
      case when p_action = 'up' then sort < r.sort else sort > r.sort end
      order by case when p_action = 'up' then -sort else sort end limit 1;
    if other.id is not null then
      update public.profile_portfolio set sort = other.sort where id = r.id;
      update public.profile_portfolio set sort = r.sort where id = other.id;
    end if;
  else raise exception 'Unknown action'; end if;
end $$;

-- Mark a date range. p_kind 'clear' removes the marks. Notes stay private.
create or replace function public.pro_avail_set(p_from date, p_to date, p_kind text, p_note text) returns int language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); n int;
begin
  if u is null then raise exception 'Sign in first'; end if;
  if p_from is null then raise exception 'Pick a date'; end if;
  p_to := coalesce(p_to, p_from);
  if p_to < p_from then raise exception 'The end date is before the start date'; end if;
  if p_to - p_from > 366 then raise exception 'Mark up to a year at a time'; end if;
  if p_kind = 'clear' then delete from public.profile_availability where user_id = u and on_date between p_from and p_to; get diagnostics n = row_count; return n; end if;
  if p_kind not in ('available','limited','unavailable') then raise exception 'Unknown availability'; end if;
  insert into public.profile_availability (user_id, on_date, kind, note)
  select u, d::date, p_kind, nullif(left(trim(coalesce(p_note, '')), 200), '') from generate_series(p_from, p_to, interval '1 day') d
  on conflict (user_id, on_date) do update set kind = excluded.kind, note = excluded.note, updated_at = now();
  get diagnostics n = row_count; return n;
end $$;

-- ---------- reviews ----------
-- Completed bookings this reviewer's company can rate on one event.
create or replace function public.crew_review_candidates(p_event uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('offer_id', o.id, 'freelancer_id', o.freelancer_id, 'name', pr.full_name, 'position', r.position,
      'work_date', r.work_date, 'review', (select to_jsonb(cr) - 'reviewer_id' from public.crew_reviews cr where cr.offer_id = o.id and cr.reviewer_org = org.id))
      order by r.work_date, pr.full_name), '[]')
  from public.events e
  cross join lateral (select x.id from public.orgs x where x.id in (e.production_org, e.labor_org) and public.is_member(x.id) order by (x.id = e.production_org) desc limit 1) org
  join public.offers o on o.event_id = e.id and o.status = 'confirmed' and o.freelancer_id <> auth.uid()
  join public.staffing_requests r on r.id = o.request_id and r.work_date <= public.pilot_today()
  join public.profiles pr on pr.id = o.freelancer_id
  where e.id = p_event $$;

create or replace function public.crew_review_save(p_offer uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; e public.events; wd date; org uuid; k text; v int;
begin
  select * into o from public.offers where id = p_offer;
  if o.id is null or o.status <> 'confirmed' then raise exception 'Only confirmed bookings can be reviewed'; end if;
  if o.freelancer_id = auth.uid() then raise exception 'You can''t review yourself'; end if;
  select * into e from public.events where id = o.event_id;
  select work_date into wd from public.staffing_requests where id = o.request_id;
  if wd is null or wd > public.pilot_today() then raise exception 'Reviews open once the shift has happened'; end if;
  select x.id into org from public.orgs x where x.id in (e.production_org, e.labor_org) and public.is_member(x.id) order by (x.id = e.production_org) desc limit 1;
  if org is null then raise exception 'Only the show''s production company or labor provider can review crew'; end if;
  foreach k in array array['technical','professionalism','punctuality','communication','teamwork','reliability'] loop
    v := nullif(p->>k, '')::int;
    if v is null or v not between 1 and 5 then raise exception 'Rate every category from 1 to 5'; end if;
  end loop;
  insert into public.crew_reviews (offer_id, event_id, freelancer_id, reviewer_id, reviewer_org, technical, professionalism, punctuality, communication, teamwork, reliability, comment)
  values (o.id, e.id, o.freelancer_id, auth.uid(), org, (p->>'technical')::int, (p->>'professionalism')::int, (p->>'punctuality')::int,
    (p->>'communication')::int, (p->>'teamwork')::int, (p->>'reliability')::int, nullif(left(trim(coalesce(p->>'comment', '')), 1500), ''))
  on conflict (offer_id, reviewer_org) do update set reviewer_id = excluded.reviewer_id, technical = excluded.technical, professionalism = excluded.professionalism,
    punctuality = excluded.punctuality, communication = excluded.communication, teamwork = excluded.teamwork, reliability = excluded.reliability,
    comment = excluded.comment, updated_at = now();
  perform public.notify_once(o.freelancer_id, e.id, 'review', 'You have a new review from ' || e.name, '/profile?tab=reviews', 'review:' || o.id || ':' || org);
end $$;

-- ---------- the profile, as the viewer may see it ----------
-- p_as: 'self' (owner editing, everything), 'member' (preview as a signed-in member), 'public' (preview as a visitor).
create or replace function public.pro_profile(p_slug text, p_as text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles; me uuid := auth.uid(); adm boolean := public.is_pilot_admin(); viewer text; vis text; priv jsonb;
  out jsonb; today date := public.pilot_today(); cfg public.profile_config;
begin
  select * into p from public.profiles where slug = lower(p_slug);
  if p.id is null then return null; end if;
  select * into cfg from public.profile_config where id = 1;
  viewer := case
    when me = p.id and coalesce(p_as, 'self') = 'self' then 'self'
    when me = p.id and p_as = 'public' then 'public'
    when me = p.id then 'member'
    when adm and p_as is null then 'admin'
    when me is null then 'public' else 'member' end;
  priv := p.privacy;
  vis := case when p.visibility_cap = 'hidden' then 'hidden'
              when p.visibility_cap = 'members' and priv->>'visibility' = 'public' then 'members'
              else coalesce(priv->>'visibility', 'members') end;
  if vis = 'public' and not public.pro_feature_ok(p.id, 'public_link') then vis := 'members'; end if;
  if viewer in ('public','member') then
    if p.moderated_at is not null or vis = 'hidden' then return jsonb_build_object('unavailable', true); end if;
    if vis = 'members' and viewer = 'public' then
      return jsonb_build_object('restricted', true, 'name', p.full_name, 'slug', p.slug); end if;
  end if;
  if viewer in ('self','admin') then priv := priv || '{"availability":true,"experience":true,"portfolio":true,"reviews":true}'; end if;

  out := jsonb_build_object(
    'id', p.id, 'slug', p.slug, 'viewer', viewer, 'visibility', vis, 'name', p.full_name, 'role_title', p.role_title,
    'city', p.city, 'state', p.state, 'years', p.years_experience, 'languages', to_jsonb(p.languages), 'work_authorized', p.work_authorized,
    'bio', p.bio, 'website', p.website, 'avatar', p.avatar_path, 'avatar_pos', p.avatar_pos,
    'cover', coalesce(p.cover_path, cfg.default_cover), 'cover_is_default', p.cover_path is null, 'cover_pos', p.cover_pos,
    'travel_ready', p.travel_ready, 'travel_radius', p.travel_radius_mi, 'service_areas', to_jsonb(p.service_areas),
    'account_verified', p.account_verified_at is not null, 'background_check', p.background_check,
    'positions', coalesce((select jsonb_agg(jsonb_build_object('position_id', u.position_id, 'acronym', ap.acronym, 'title', ap.title,
        'department', d.name, 'dept_order', d.display_order, 'level', u.level, 'years', u.years, 'is_preferred', u.is_preferred,
        'verified', exists (select 1 from public.tech_verifications tv where tv.user_id = p.id and tv.position_id = u.position_id),
        'evaluated', exists (select 1 from public.tech_evaluations te where te.user_id = p.id and te.position_id = u.position_id))
        order by u.is_preferred desc, d.display_order, ap.display_order)
      from public.user_positions u join public.av_positions ap on ap.id = u.position_id join public.av_departments d on d.id = ap.department_id
      where u.user_id = p.id and u.removed_at is null), '[]'),
    'skills', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'category', s.category) order by s.category, s.display_order)
      from public.user_skills us join public.av_skills s on s.id = us.skill_id where us.user_id = p.id and us.removed_at is null), '[]'),
    'certs', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'issuer', c.issuer, 'issued_on', c.issued_on, 'expires_on', c.expires_on,
        'status', c.status, 'has_doc', c.document_path is not null and viewer in ('self','admin'),
        'category', coalesce((select ac.category from public.av_certifications ac where ac.id = c.certification_id), 'Other'))
        order by (c.status = 'verified') desc, c.name)
      from public.user_certifications c where c.user_id = p.id and c.removed_at is null and (viewer in ('self','admin') or c.status <> 'rejected')), '[]'));

  if viewer in ('self','admin') or (viewer = 'member' and (priv->>'email')::boolean) then out := out || jsonb_build_object('email', p.email); end if;
  if viewer in ('self','admin') or (viewer = 'member' and (priv->>'phone')::boolean) then out := out || jsonb_build_object('phone', p.phone); end if;
  if viewer in ('self','admin') or (priv->>'rates')::boolean then out := out || jsonb_build_object('day_rate', p.day_rate, 'hourly_rate', p.hourly_rate); end if;

  if (priv->>'experience')::boolean then
    out := out || jsonb_build_object('resume', p.resume_path, 'resume_name', p.resume_name,
      'experience', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.current desc, coalesce(x.end_on, 'infinity'::date) desc, x.start_on desc nulls last)
        from public.profile_experience x where x.user_id = p.id), '[]'));
  end if;
  if (priv->>'portfolio')::boolean then
    out := out || jsonb_build_object('portfolio', coalesce((select jsonb_agg((to_jsonb(x) - 'user_id' - 'moderated_by')
        || jsonb_build_object('client', case when x.hide_client and viewer not in ('self','admin') then null else x.client end)
        order by x.featured desc, x.sort)
      from public.profile_portfolio x where x.user_id = p.id and (x.moderated_at is null or viewer in ('self','admin'))), '[]'));
  end if;
  if (priv->>'availability')::boolean then
    out := out || jsonb_build_object('availability', jsonb_build_object('status', p.availability_status, 'weekdays', to_jsonb(p.avail_weekdays),
      'shifts', to_jsonb(p.pref_shifts),
      'dates', coalesce((select jsonb_agg(jsonb_build_object('d', a.on_date, 'kind', a.kind) || case when viewer = 'self' then jsonb_build_object('note', a.note) else '{}' end order by a.on_date)
        from public.profile_availability a where a.user_id = p.id and a.on_date between today and today + 180), '[]'),
      -- confirmed bookings: dates only for others; the technician also sees which show
      'booked', coalesce((select jsonb_agg(distinct jsonb_build_object('d', r.work_date) || case when viewer = 'self' then jsonb_build_object('event', e.name, 'event_id', e.id, 'position', r.position) else '{}' end)
        from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id
        where o.freelancer_id = p.id and o.status = 'confirmed' and r.work_date between today and today + 180), '[]')));
  else
    out := out || jsonb_build_object('availability', jsonb_build_object('status', null, 'hidden', true));
  end if;
  if (priv->>'reviews')::boolean then
    out := out || jsonb_build_object('reviews', (
      select jsonb_build_object('count', count(*),
        'completed', (select count(*) from public.offers o join public.staffing_requests r on r.id = o.request_id
                      where o.freelancer_id = p.id and o.status = 'confirmed' and r.work_date < today),
        'avg', case when count(*) = 0 then null else jsonb_build_object(
          'overall', round(avg((technical + professionalism + punctuality + communication + teamwork + reliability) / 6.0), 1),
          'technical', round(avg(technical), 1), 'professionalism', round(avg(professionalism), 1), 'punctuality', round(avg(punctuality), 1),
          'communication', round(avg(communication), 1), 'teamwork', round(avg(teamwork), 1), 'reliability', round(avg(reliability), 1)) end,
        'items', coalesce(jsonb_agg(jsonb_build_object('id', cr.id, 'org', og.name, 'event', case when viewer in ('self','admin') then ev.name end, 'date', cr.created_at::date,
            'overall', round((technical + professionalism + punctuality + communication + teamwork + reliability) / 6.0, 1), 'comment', cr.comment,
            'scores', jsonb_build_object('technical', technical, 'professionalism', professionalism, 'punctuality', punctuality,
              'communication', communication, 'teamwork', teamwork, 'reliability', reliability)) order by cr.created_at desc) filter (where cr.id is not null), '[]'))
      from public.crew_reviews cr join public.orgs og on og.id = cr.reviewer_org join public.events ev on ev.id = cr.event_id
      where cr.freelancer_id = p.id and cr.moderated_at is null));
  end if;
  if viewer in ('self','admin') then
    out := out || jsonb_build_object('privacy', p.privacy, 'visibility_cap', p.visibility_cap, 'moderated', p.moderated_reason,
      'completion', public.pro_completion(p.id), 'missing_required', to_jsonb(public.pro_missing_required(p.id)),
      'paid', public.pro_paid(p.id), 'paid_features', to_jsonb(cfg.paid_features), 'free_portfolio_limit', cfg.free_portfolio_limit,
      'day_rate', p.day_rate, 'hourly_rate', p.hourly_rate, 'avail_weekdays', to_jsonb(p.avail_weekdays));
  end if;
  return out;
end $$;

create or replace function public.pro_config_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(c) - 'updated_by' from public.profile_config c where id = 1 $$;

-- ---------- MAVS admin ----------
create or replace function public.admin_profiles(p_q text, p_filter text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','moderation','content','settings']);
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'slug', p.slug, 'city', p.city,
      'visibility', p.privacy->>'visibility', 'cap', p.visibility_cap, 'hidden', p.moderated_at is not null, 'moderated_reason', p.moderated_reason,
      'verified', p.account_verified_at is not null, 'background', p.background_check, 'completion', (public.pro_completion(p.id)->>'pct')::int,
      'portfolio', (select count(*) from public.profile_portfolio x where x.user_id = p.id),
      'reports', (select count(*) from public.support_tickets t where t.target_type = 'user' and t.target_id = p.id and t.status not in ('resolved','closed'))) x
    from public.profiles p
    where (coalesce(p_q, '') = '' or p.full_name ilike '%' || p_q || '%' or p.email ilike '%' || p_q || '%' or p.slug ilike '%' || p_q || '%')
      and (exists (select 1 from public.labor_roster r where r.user_id = p.id) or not exists (select 1 from public.memberships m where m.user_id = p.id)
           or exists (select 1 from public.user_positions u where u.user_id = p.id and u.removed_at is null))
      and case coalesce(p_filter, '')
        when 'reported' then exists (select 1 from public.support_tickets t where t.target_type = 'user' and t.target_id = p.id and t.status not in ('resolved','closed'))
        when 'hidden' then p.moderated_at is not null or p.visibility_cap is not null
        when 'pending' then p.background_check = 'pending'
        else true end
    limit 200) s), '[]');
end $$;

create or replace function public.admin_profile_set(p_user uuid, p jsonb, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Member not found'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for the audit history'; end if;
  perform set_config('mavs.reason', p_reason, true);
  if p ? 'account_verified' then
    perform public.admin_require('accounts');
    update public.profiles set account_verified_at = case when (p->>'account_verified')::boolean then coalesce(account_verified_at, now()) end,
      account_verified_by = case when (p->>'account_verified')::boolean then auth.uid() end where id = p_user;
  end if;
  if p ? 'background_check' then
    perform public.admin_require('accounts');
    if p->>'background_check' not in ('none','pending','passed') then raise exception 'Unknown status'; end if;
    update public.profiles set background_check = p->>'background_check', background_checked_at = now() where id = p_user;
  end if;
  if p ? 'visibility_cap' then
    perform public.admin_require('moderation');
    update public.profiles set visibility_cap = nullif(p->>'visibility_cap', '') where id = p_user;
    if nullif(p->>'visibility_cap', '') is not null then
      perform public.notify_user(p_user, null, 'moderation', 'MyAVSpace limited who can see your profile: ' || left(trim(p_reason), 120), '/support/new?kind=appeal&type=user&id=' || p_user);
    end if;
  end if;
end $$;

create or replace function public.admin_profile_config_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare allowed text[] := array['photo','professional','about','preferred','skills','experience','portfolio','availability','service_area'];
begin
  perform public.admin_require_any(array['settings','content']);
  perform set_config('mavs.reason', 'Profile settings', true);
  if coalesce(p->>'default_cover', '') <> '' and (p->>'default_cover') !~ '^(/brand/|https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/site-images/)' then
    raise exception 'Pick the cover from the site picture library'; end if;
  update public.profile_config set
    default_cover = nullif(p->>'default_cover', ''),
    required_fields = coalesce((select array_agg(x) from jsonb_array_elements_text(p->'required_fields') x
      where x in ('full_name','photo','preferred_position','city','about','years_experience','service_area')), '{}'),
    completion_items = coalesce((select array_agg(x) from jsonb_array_elements_text(p->'completion_items') x where x = any (allowed)), '{}'),
    paid_features = coalesce((select array_agg(x) from jsonb_array_elements_text(p->'paid_features') x where x in ('public_link','portfolio_video','share_tools')), '{}'),
    free_portfolio_limit = coalesce(nullif(p->>'free_portfolio_limit', '')::int, 12), updated_at = now(), updated_by = auth.uid()
  where id = 1;
  if (select cardinality(completion_items) from public.profile_config where id = 1) = 0 then raise exception 'Keep at least one completion item'; end if;
end $$;

create or replace function public.admin_cert_catalog_save(p_id uuid, p_name text, p_issuer text, p_category text, p_safety boolean, p_active boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  perform public.admin_require('content');
  perform set_config('mavs.reason', 'Certification catalog', true);
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Name the certification'; end if;
  if length(trim(coalesce(p_category, ''))) < 2 then raise exception 'Pick a category'; end if;
  if p_id is null then
    insert into public.av_certifications (name, issuer, category, safety_sensitive, active) values (trim(p_name), nullif(trim(p_issuer), ''), trim(p_category), coalesce(p_safety, false), true) returning id into rid;
  else
    update public.av_certifications set name = trim(p_name), issuer = nullif(trim(p_issuer), ''), category = trim(p_category), safety_sensitive = coalesce(p_safety, false),
      active = coalesce(p_active, true), updated_at = now() where id = p_id returning id into rid;
  end if;
  return rid;
end $$;

-- Hide a review from the profile (moderation).
create or replace function public.admin_review_hide(p_id uuid, p_hide boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('moderation');
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason'; end if;
  perform set_config('mavs.reason', p_reason, true);
  update public.crew_reviews set moderated_at = case when p_hide then now() end, moderated_reason = case when p_hide then left(trim(p_reason), 300) end,
    moderated_by = case when p_hide then auth.uid() end where id = p_id;
  if not found then raise exception 'Review not found'; end if;
end $$;

-- ---------- certification renewal reminders (daily job) ----------
create or replace function public.run_profile_reminders() returns void language plpgsql security definer set search_path = '' as $$
declare r record; today date := public.pilot_today();
begin
  for r in select c.id, c.user_id, c.name, c.expires_on from public.user_certifications c
           where c.removed_at is null and c.expires_on is not null and c.expires_on between today - 1 and today + 30 loop
    if r.expires_on < today then
      perform public.notify_once(r.user_id, null, 'cert', r.name || ' has expired. Upload the renewed certificate.', '/profile?tab=skills', 'cert-expired:' || r.id || ':' || r.expires_on);
    else
      perform public.notify_once(r.user_id, null, 'cert', r.name || ' expires on ' || to_char(r.expires_on, 'Mon DD, YYYY') || '. Renew it to stay bookable.', '/profile?tab=skills', 'cert-30:' || r.id || ':' || r.expires_on);
    end if;
  end loop;
end $$;

do $$ declare d text;
begin
  d := pg_get_functiondef('public.run_due_admin_jobs()'::regprocedure);
  if position('run_profile_reminders' in d) = 0 then
    d := replace(d, '  perform public.run_due_comms();', '  perform public.run_profile_reminders();' || chr(10) || '  perform public.run_due_comms();');
    if position('run_profile_reminders' in d) = 0 then raise exception 'run_due_admin_jobs patch point not found'; end if;
    execute d;
  end if;

  -- admin_moderate: profiles (type user) and portfolio items
  d := pg_get_functiondef('public.admin_moderate(text,uuid,boolean,text,uuid)'::regprocedure);
  if position('profile_portfolio' in d) = 0 then
    d := replace(d, 'when ''org'' then ''orgs'' end;', 'when ''org'' then ''orgs'' when ''user'' then ''profiles'' when ''portfolio'' then ''profile_portfolio'' end;');
    d := replace(d, 'lbl := public.support_target_label(p_type, p_id);',
      'lbl := coalesce(public.support_target_label(p_type, p_id), case when p_type = ''portfolio'' then (select ''Portfolio project: '' || title from public.profile_portfolio where id = p_id) end);' || chr(10) ||
      '  if p_type = ''user'' then lbl := ''Profile: '' || lbl; end if;');
    d := replace(d, 'when ''org'' then array(select m.user_id from public.memberships m where m.org_id = p_id and m.role = ''admin'') end;',
      'when ''org'' then array(select m.user_id from public.memberships m where m.org_id = p_id and m.role = ''admin'')' || chr(10) ||
      '    when ''user'' then array[p_id]' || chr(10) ||
      '    when ''portfolio'' then array(select user_id from public.profile_portfolio where id = p_id) end;');
    if position('profile_portfolio' in d) = 0 or position('array[p_id]' in d) = 0 then raise exception 'admin_moderate patch point not found'; end if;
    execute d;
  end if;
end $$;

-- ---------- permissions ----------
do $$ declare f text;
begin
  foreach f in array array['pro_paid(uuid)','pro_feature_ok(uuid,text)','pro_ensure_slug(uuid)','pro_missing_required(uuid)','pro_completion(uuid)',
    'pro_update(jsonb)','pro_set_media(text,text,text,text)','pro_set_privacy(jsonb)','pro_set_slug(text)','pro_experience_save(uuid,jsonb)','pro_experience_delete(uuid)',
    'pro_portfolio_save(uuid,jsonb)','pro_portfolio_action(uuid,text)','pro_avail_set(date,date,text,text)','crew_review_candidates(uuid)','crew_review_save(uuid,jsonb)',
    'pro_profile(text,text)','pro_config_public()','admin_profiles(text,text)','admin_profile_set(uuid,jsonb,text)','admin_profile_config_save(jsonb)',
    'admin_cert_catalog_save(uuid,text,text,text,boolean,boolean)','admin_review_hide(uuid,boolean,text)','run_profile_reminders()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
  end loop;
  foreach f in array array['pro_update(jsonb)','pro_set_media(text,text,text,text)','pro_set_privacy(jsonb)','pro_set_slug(text)','pro_experience_save(uuid,jsonb)',
    'pro_experience_delete(uuid)','pro_portfolio_save(uuid,jsonb)','pro_portfolio_action(uuid,text)','pro_avail_set(date,date,text,text)',
    'crew_review_candidates(uuid)','crew_review_save(uuid,jsonb)','pro_profile(text,text)','pro_config_public()','admin_profiles(text,text)',
    'admin_profile_set(uuid,jsonb,text)','admin_profile_config_save(jsonb)','admin_cert_catalog_save(uuid,text,text,text,boolean,boolean)','admin_review_hide(uuid,boolean,text)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- visitors can open public profile links
  grant execute on function public.pro_profile(text, text) to anon;
  -- the owner's own page creates their link
  execute 'create or replace function public.pro_my_slug() returns text language sql security definer set search_path = '''' as $f$ select public.pro_ensure_slug(auth.uid()) $f$';
  revoke all on function public.pro_my_slug() from public, anon;
  grant execute on function public.pro_my_slug() to authenticated;
end $$;
