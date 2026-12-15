-- pro_profile_part1: production applied the profile redesign in two parts (#51). Part 1: tables, columns, indexes,
-- storage policies and helper functions. Part 2 follows in 20261210165416_pro_profile_part2.sql.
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

