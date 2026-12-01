-- Classes (training listings with registration) and Jobs (staff positions and longer contracts).
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  title text not null check (length(title) between 1 and 140),
  instructor text, provider text,
  class_date date not null, start_time time not null, duration text,
  format text not null default 'in_person' check (format in ('online','in_person')),
  location text, price numeric(8,2) not null default 0 check (price >= 0),
  seats int not null default 20 check (seats > 0),
  level text, description text check (length(description) <= 1200),
  status text not null default 'open' check (status in ('open','cancelled')),
  created_by uuid references auth.users, created_at timestamptz not null default now()
);
alter table public.classes enable row level security;
create policy classes_select on public.classes for select to authenticated using (status = 'open' or public.is_member(org_id));

create table if not exists public.class_registrations (
  class_id uuid not null references public.classes on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  status text not null default 'registered' check (status in ('registered','cancelled')),
  created_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
alter table public.class_registrations enable row level security;
create policy class_reg_select on public.class_registrations for select to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.classes c where c.id = class_registrations.class_id and public.is_member(c.org_id)));

create or replace function public.list_classes()
returns table (id uuid, org_id uuid, org_name text, title text, instructor text, provider text, class_date date, start_time time, duration text, format text,
  location text, price numeric, seats int, taken int, level text, description text, status text, mine boolean, can_manage boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.org_id, o.name, c.title, c.instructor, c.provider, c.class_date, c.start_time, c.duration, c.format, c.location, c.price, c.seats,
    (select count(*)::int from public.class_registrations r where r.class_id = c.id and r.status = 'registered'),
    c.level, c.description, c.status,
    exists (select 1 from public.class_registrations r where r.class_id = c.id and r.user_id = auth.uid() and r.status = 'registered'),
    public.is_member(c.org_id)
  from public.classes c join public.orgs o on o.id = c.org_id
  where auth.uid() is not null and (c.status = 'open' or public.is_member(c.org_id)) and c.class_date >= public.pilot_today() - 1
  order by c.class_date, c.start_time;
$$;

create or replace function public.save_class(p_org uuid, p_title text, p_instructor text, p_provider text, p_date date, p_time time, p_duration text,
  p_format text, p_location text, p_price numeric, p_seats int, p_level text, p_description text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can list a class'; end if;
  if coalesce(trim(p_title), '') = '' or p_date is null or p_time is null then raise exception 'Enter a title, date and start time'; end if;
  if p_date < public.pilot_today() then raise exception 'The class date is in the past'; end if;
  insert into public.classes (org_id, title, instructor, provider, class_date, start_time, duration, format, location, price, seats, level, description, created_by)
  values (p_org, left(trim(p_title), 140), nullif(trim(p_instructor), ''), coalesce(nullif(trim(p_provider), ''), (select name from public.orgs where id = p_org)),
    p_date, p_time, nullif(trim(p_duration), ''), case when p_format = 'online' then 'online' else 'in_person' end, nullif(trim(p_location), ''),
    greatest(coalesce(p_price, 0), 0), greatest(coalesce(p_seats, 20), 1), nullif(trim(p_level), ''), nullif(left(trim(p_description), 1200), ''), auth.uid())
  returning id into cid;
  return cid;
end $$;

create or replace function public.cancel_class(p_class uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.classes; r record;
begin
  select * into c from public.classes where id = p_class;
  if c.id is null or not public.is_org_admin(c.org_id) then raise exception 'Only the company that listed it can cancel this class'; end if;
  update public.classes set status = 'cancelled' where id = p_class;
  for r in select user_id from public.class_registrations where class_id = p_class and status = 'registered' loop
    perform public.notify_user(r.user_id, null, 'class', 'Class cancelled: ' || c.title, '/classes');
  end loop;
end $$;

create or replace function public.register_class(p_class uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.classes; n int;
begin
  select * into c from public.classes where id = p_class for update;
  if c.id is null or c.status <> 'open' then raise exception 'This class is not open'; end if;
  if coalesce(p_on, true) then
    select count(*) into n from public.class_registrations where class_id = p_class and status = 'registered' and user_id <> auth.uid();
    if n >= c.seats then raise exception 'This class is full'; end if;
    insert into public.class_registrations (class_id, user_id) values (p_class, auth.uid())
      on conflict (class_id, user_id) do update set status = 'registered', created_at = now();
    perform public.notify_org(c.org_id, null, 'class_reg', coalesce((select full_name from public.profiles where id = auth.uid()), 'Someone') || ' registered for ' || c.title, '/classes');
  else
    update public.class_registrations set status = 'cancelled' where class_id = p_class and user_id = auth.uid();
  end if;
end $$;

create or replace function public.class_roster(p_class uuid)
returns table (full_name text, role_title text, registered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name, p.role_title, r.created_at from public.class_registrations r join public.profiles p on p.id = r.user_id
  join public.classes c on c.id = r.class_id
  where r.class_id = p_class and r.status = 'registered' and public.is_member(c.org_id) order by r.created_at;
$$;

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  title text not null check (length(title) between 1 and 140),
  job_type text not null default 'Full-time staff',
  location text, pay text,
  description text check (length(description) <= 2000),
  requirements text[] not null default '{}',
  status text not null default 'open' check (status in ('open','closed')),
  created_by uuid references auth.users, created_at timestamptz not null default now()
);
alter table public.jobs enable row level security;
create policy jobs_select on public.jobs for select to authenticated using (status = 'open' or public.is_member(org_id));

create table if not exists public.job_applications (
  job_id uuid not null references public.jobs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  note text check (length(note) <= 1000),
  status text not null default 'applied' check (status in ('applied','reviewing','hired','declined','withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (job_id, user_id)
);
alter table public.job_applications enable row level security;
create policy job_apps_select on public.job_applications for select to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.jobs j where j.id = job_applications.job_id and public.is_member(j.org_id)));

create or replace function public.save_job(p_org uuid, p_title text, p_type text, p_location text, p_pay text, p_description text, p_requirements text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare jid uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can post a position'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the position a title'; end if;
  insert into public.jobs (org_id, title, job_type, location, pay, description, requirements, created_by)
  values (p_org, left(trim(p_title), 140), coalesce(nullif(trim(p_type), ''), 'Full-time staff'), nullif(trim(p_location), ''), nullif(trim(p_pay), ''),
    nullif(left(trim(p_description), 2000), ''),
    coalesce((select array_agg(left(trim(x), 200)) from unnest(string_to_array(coalesce(p_requirements, ''), E'\n')) x where trim(x) <> ''), '{}'), auth.uid())
  returning id into jid;
  return jid;
end $$;

create or replace function public.close_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null or not public.is_org_admin(j.org_id) then raise exception 'Only the company that posted it can close this position'; end if;
  update public.jobs set status = 'closed' where id = p_job;
end $$;

create or replace function public.apply_job(p_job uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null or j.status <> 'open' then raise exception 'This position is closed'; end if;
  if public.is_member(j.org_id) then raise exception 'You already work at this company'; end if;
  insert into public.job_applications (job_id, user_id, note) values (p_job, auth.uid(), nullif(left(trim(p_note), 1000), ''))
    on conflict (job_id, user_id) do update set note = excluded.note, status = 'applied', updated_at = now()
    where public.job_applications.status = 'withdrawn';
  if not found then raise exception 'You already applied'; end if;
  perform public.notify_org(j.org_id, null, 'job_app', coalesce((select full_name from public.profiles where id = auth.uid()), 'Someone') || ' applied for ' || j.title, '/jobs');
end $$;

create or replace function public.withdraw_job_application(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.job_applications set status = 'withdrawn', updated_at = now() where job_id = p_job and user_id = auth.uid() and status in ('applied','reviewing');
  if not found then raise exception 'There is no open application to withdraw'; end if;
end $$;

create or replace function public.set_job_applicant(p_job uuid, p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null or not public.is_member(j.org_id) then raise exception 'Only the company that posted it can update applicants'; end if;
  if p_status not in ('reviewing','hired','declined') then raise exception 'Pick reviewing, hired or declined'; end if;
  update public.job_applications set status = p_status, updated_at = now() where job_id = p_job and user_id = p_user and status <> 'withdrawn';
  if not found then raise exception 'That application is not open'; end if;
  perform public.notify_user(p_user, null, 'job_status', j.title || ' at ' || (select name from public.orgs where id = j.org_id) || ': ' ||
    case p_status when 'reviewing' then 'your application is being reviewed' when 'hired' then 'you got the position' else 'they went another way' end, '/jobs');
end $$;

create or replace function public.job_applicants(p_job uuid)
returns table (user_id uuid, full_name text, role_title text, city text, skills text[], note text, status text, applied_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.user_id, p.full_name, p.role_title, p.city, p.skills, a.note, a.status, a.created_at
  from public.job_applications a join public.profiles p on p.id = a.user_id join public.jobs j on j.id = a.job_id
  where a.job_id = p_job and public.is_member(j.org_id) and a.status <> 'withdrawn' order by a.created_at;
$$;

revoke execute on function public.list_classes(), public.save_class(uuid, text, text, text, date, time, text, text, text, numeric, int, text, text), public.cancel_class(uuid),
  public.register_class(uuid, boolean), public.class_roster(uuid), public.save_job(uuid, text, text, text, text, text, text), public.close_job(uuid), public.apply_job(uuid, text),
  public.withdraw_job_application(uuid), public.set_job_applicant(uuid, uuid, text), public.job_applicants(uuid) from public, anon;
grant execute on function public.list_classes(), public.save_class(uuid, text, text, text, date, time, text, text, text, numeric, int, text, text), public.cancel_class(uuid),
  public.register_class(uuid, boolean), public.class_roster(uuid), public.save_job(uuid, text, text, text, text, text, text), public.close_job(uuid), public.apply_job(uuid, text),
  public.withdraw_job_application(uuid), public.set_job_applicant(uuid, uuid, text), public.job_applicants(uuid) to authenticated;
