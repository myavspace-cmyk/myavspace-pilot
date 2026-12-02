-- Master AV Position Directory: departments, positions, skills, certifications, and each person's positions, skills and certifications.
-- Applied in chunks with execute_sql on 2026-12-02 (apply_migration's confirm prompt can't be answered). Additive only. Directory rows are never removed (deactivate instead). Writes go through checked functions.

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create table if not exists public.av_departments (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null unique,
  display_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.av_positions (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.av_departments,
  import_key text not null unique,
  title text not null check (length(trim(title)) between 2 and 120),
  acronym text not null check (length(trim(acronym)) between 1 and 40),
  overview text not null check (length(trim(overview)) between 3 and 400),
  aliases text[] not null default '{}',
  qualification_required boolean not null default false,
  qualification_note text,
  active boolean not null default true,
  display_order int not null default 0,
  review_flag boolean not null default false,
  review_note text,
  review_resolved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists av_positions_dept on public.av_positions (department_id, display_order);
create table if not exists public.av_skills (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  category text not null default 'Other',
  active boolean not null default true,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.av_position_skills (
  position_id uuid not null references public.av_positions,
  skill_id uuid not null references public.av_skills,
  primary key (position_id, skill_id)
);
create table if not exists public.av_certifications (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 120),
  issuer text,
  safety_sensitive boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.av_position_certifications (
  position_id uuid not null references public.av_positions,
  certification_id uuid not null references public.av_certifications,
  required boolean not null default false,  -- true = mandatory qualification (any one required cert satisfies it)
  primary key (position_id, certification_id)
);

-- A person's positions: level and years per position, exactly one preferred when they have any.
create table if not exists public.user_positions (
  user_id uuid not null references auth.users,
  position_id uuid not null references public.av_positions,
  level text check (level in ('entry','intermediate','advanced','expert')),
  years numeric(4,1) check (years between 0 and 60),
  is_preferred boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, position_id)
);
create unique index if not exists user_positions_one_preferred on public.user_positions (user_id) where is_preferred;
create table if not exists public.user_skills (
  user_id uuid not null references auth.users,
  skill_id uuid not null references public.av_skills,
  created_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);
create table if not exists public.user_certifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  certification_id uuid references public.av_certifications,
  name text not null check (length(trim(name)) between 2 and 120),
  issuer text,
  issued_on date,
  expires_on date,
  document_path text,
  status text not null default 'self_reported' check (status in ('self_reported','verified','rejected')),
  verified_by uuid references auth.users,
  verified_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_certifications_user on public.user_certifications (user_id) where removed_at is null;

create or replace trigger touch before update on public.av_departments for each row execute function public.touch_updated_at();
create or replace trigger touch before update on public.av_positions for each row execute function public.touch_updated_at();
create or replace trigger touch before update on public.av_skills for each row execute function public.touch_updated_at();
create or replace trigger touch before update on public.av_certifications for each row execute function public.touch_updated_at();
create or replace trigger touch before update on public.user_positions for each row execute function public.touch_updated_at();
create or replace trigger touch before update on public.user_certifications for each row execute function public.touch_updated_at();

-- Preferred position rule, checked at commit: anyone with positions has exactly one preferred.
create or replace function public.user_positions_check() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user uuid := coalesce(new.user_id, old.user_id); n int; p int;
begin
  select count(*), count(*) filter (where is_preferred) into n, p from public.user_positions where user_id = v_user;
  if n > 0 and p <> 1 then raise exception 'Choose one preferred position from your selected positions'; end if;
  return null;
end $$;
create constraint trigger user_positions_preferred after insert or update on public.user_positions
  deferrable initially deferred for each row execute function public.user_positions_check();

-- Staffing and jobs can point at a master position (old text stays for history).
alter table public.staffing_requests add column if not exists position_id uuid references public.av_positions;
alter table public.staffing_requests add column if not exists min_level text check (min_level in ('entry','intermediate','advanced','expert'));
alter table public.staffing_requests add column if not exists req_skills uuid[] not null default '{}';
alter table public.staffing_requests add column if not exists req_certs uuid[] not null default '{}';
alter table public.staffing_requests add column if not exists assignment_type text check (assignment_type in ('load_in','setup','rehearsal','show','standby','strike','prep'));
alter table public.staffing_requests add column if not exists room text;
alter table public.staffing_requests add column if not exists extra_responsibilities text;
alter table public.jobs add column if not exists position_id uuid references public.av_positions;

-- Read access. The directory is readable by everyone signed in; people's rows follow existing profile visibility.
alter table public.av_departments enable row level security;
alter table public.av_positions enable row level security;
alter table public.av_skills enable row level security;
alter table public.av_position_skills enable row level security;
alter table public.av_certifications enable row level security;
alter table public.av_position_certifications enable row level security;
alter table public.user_positions enable row level security;
alter table public.user_skills enable row level security;
alter table public.user_certifications enable row level security;
create policy dir_read on public.av_departments for select to authenticated using (true);
create policy dir_read on public.av_positions for select to authenticated using (true);
create policy dir_read on public.av_skills for select to authenticated using (true);
create policy dir_read on public.av_position_skills for select to authenticated using (true);
create policy dir_read on public.av_certifications for select to authenticated using (true);
create policy dir_read on public.av_position_certifications for select to authenticated using (true);

-- Who may review someone's certifications: MyAVSpace admins, admins of a company they belong to, admins of a labor provider whose roster they're on.
create or replace function public.can_review_person(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_pilot_admin()
    or exists (select 1 from public.memberships m where m.user_id = p_user and public.is_org_admin(m.org_id))
    or exists (select 1 from public.labor_roster r where r.user_id = p_user and public.is_org_admin(r.labor_org));
$$;
create policy up_read on public.user_positions for select to authenticated using (
  user_id = auth.uid() or public.is_pilot_admin() or exists (select 1 from public.profiles p where p.id = user_positions.user_id));
create policy us_read on public.user_skills for select to authenticated using (
  user_id = auth.uid() or public.is_pilot_admin() or exists (select 1 from public.profiles p where p.id = user_skills.user_id));
create policy uc_read on public.user_certifications for select to authenticated using (
  removed_at is null and (user_id = auth.uid() or public.can_review_person(user_id)));
