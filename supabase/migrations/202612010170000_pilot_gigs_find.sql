-- Phase 9: gigs (labor posts an open spot freelancers can apply to) and Find freelancers.
alter table public.profiles add column if not exists discoverable boolean not null default false;

create or replace function public.set_discoverable(p_on boolean) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set discoverable = coalesce(p_on, false) where id = auth.uid();
$$;

-- Discoverable freelancers, without contact details. Labor and production members only.
create or replace function public.find_freelancers(p_q text)
returns table (user_id uuid, full_name text, role_title text, city text, skills text[], bio text, on_my_roster boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare q text := '%' || lower(coalesce(trim(p_q), '')) || '%';
begin
  if not exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind in ('labor','production')) then
    raise exception 'Only production and labor companies can search freelancers';
  end if;
  return query
    select p.id, p.full_name, p.role_title, p.city, p.skills, p.bio,
      exists (select 1 from public.labor_roster r where r.user_id = p.id and public.is_member(r.labor_org))
    from public.profiles p
    where p.discoverable and p.id <> auth.uid()
      and not exists (select 1 from public.memberships m where m.user_id = p.id)
      and (lower(coalesce(p.full_name, '')) like q or lower(coalesce(p.role_title, '')) like q or lower(coalesce(p.city, '')) like q
           or exists (select 1 from unnest(p.skills) s where lower(s) like q))
    order by p.full_name limit 100;
end $$;

create table if not exists public.gigs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.staffing_requests on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  labor_org uuid not null references public.orgs on delete cascade,
  rate numeric(8,2) not null check (rate > 0),
  notes text,
  status text not null default 'open' check (status in ('open','filled','closed')),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);
alter table public.gigs enable row level security;
-- The posted rate is freelancer pay, so the table is labor-only; freelancers browse through open_gigs().
create policy gigs_select on public.gigs for select to authenticated using (public.is_member(labor_org));

create table if not exists public.gig_applications (
  gig_id uuid not null references public.gigs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  note text,
  status text not null default 'applied' check (status in ('applied','selected','not_selected','withdrawn')),
  created_at timestamptz not null default now(),
  primary key (gig_id, user_id)
);
alter table public.gig_applications enable row level security;
create policy gig_apps_select on public.gig_applications for select to authenticated using (
  user_id = auth.uid() or exists (select 1 from public.gigs g where g.id = gig_applications.gig_id and public.is_member(g.labor_org))
);

create or replace function public.publish_gig(p_request uuid, p_rate numeric, p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; gid uuid;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can post this gig'; end if;
  if r.status <> 'routed' then raise exception 'Only open, routed positions can be posted as gigs'; end if;
  if coalesce(p_rate, 0) <= 0 then raise exception 'Enter the hourly rate you will pay'; end if;
  insert into public.gigs (request_id, event_id, labor_org, rate, notes, created_by)
  values (p_request, r.event_id, r.labor_org, p_rate, nullif(left(trim(p_notes), 600), ''), auth.uid())
  on conflict (request_id) do update set rate = excluded.rate, notes = excluded.notes, status = 'open'
  returning id into gid;
  perform public.log_activity(r.event_id, 'gig_posted', r.position);
  return gid;
end $$;

create or replace function public.close_gig(p_gig uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.gigs;
begin
  select * into g from public.gigs where id = p_gig for update;
  if g.id is null or not public.is_member(g.labor_org) then raise exception 'Only the labor company can close this gig'; end if;
  update public.gigs set status = 'closed' where id = p_gig;
  update public.gig_applications set status = 'not_selected' where gig_id = p_gig and status = 'applied';
end $$;

-- Open gigs for freelancers. Hidden from the planner and production of that show, who never see pay.
create or replace function public.open_gigs()
returns table (gig_id uuid, event_name text, venue text, city text, "position" text, work_date date, call_time time, hours numeric,
  rate numeric, notes text, labor_name text, my_status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.id, e.name, e.venue, e.city, r.position, r.work_date, r.call_time, r.hours, g.rate, g.notes, o.name,
    (select a.status from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()), g.created_at
  from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id join public.orgs o on o.id = g.labor_org
  where auth.uid() is not null
    and (g.status = 'open' or exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()))
    and coalesce(public.event_role(g.event_id), 'freelancer') = 'freelancer'
    and not exists (select 1 from public.memberships m where m.user_id = auth.uid())
  order by r.work_date, r.call_time;
$$;

create or replace function public.apply_gig(p_gig uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.gigs;
begin
  select * into g from public.gigs where id = p_gig;
  if g.id is null or g.status <> 'open' then raise exception 'This gig is no longer open'; end if;
  if exists (select 1 from public.memberships m where m.user_id = auth.uid()) then raise exception 'Only freelancers can apply to gigs'; end if;
  if exists (select 1 from public.offers o where o.request_id = g.request_id and o.freelancer_id = auth.uid() and o.status in ('sent','confirmed')) then
    raise exception 'You already have an offer for this spot';
  end if;
  insert into public.gig_applications (gig_id, user_id, note) values (p_gig, auth.uid(), nullif(left(trim(p_note), 400), ''))
  on conflict (gig_id, user_id) do update set note = excluded.note, status = 'applied', created_at = now()
    where public.gig_applications.status in ('withdrawn','applied');
  if not found then raise exception 'You can''t reapply to this gig'; end if;
end $$;

create or replace function public.withdraw_application(p_gig uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.gig_applications set status = 'withdrawn' where gig_id = p_gig and user_id = auth.uid() and status = 'applied';
  if not found then raise exception 'There is no open application to withdraw'; end if;
end $$;

-- Labor picks an applicant: they join the crew list and get an offer at the posted rate.
create or replace function public.select_applicant(p_gig uuid, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.gigs; oid uuid;
begin
  select * into g from public.gigs where id = p_gig for update;
  if g.id is null or not public.is_member(g.labor_org) then raise exception 'Only the labor company can select applicants'; end if;
  if g.status <> 'open' then raise exception 'This gig is not open'; end if;
  if not exists (select 1 from public.gig_applications where gig_id = p_gig and user_id = p_user and status = 'applied') then raise exception 'That person has not applied'; end if;
  insert into public.labor_roster (labor_org, user_id) values (g.labor_org, p_user) on conflict do nothing;
  oid := public.send_offer(g.request_id, p_user, g.rate);
  update public.gig_applications set status = 'selected' where gig_id = p_gig and user_id = p_user;
  return oid;
end $$;

-- Labor adds a discoverable freelancer (or a gig applicant) to its crew list.
create or replace function public.add_to_roster(p_labor_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_labor_org) or not exists (select 1 from public.orgs where id = p_labor_org and kind = 'labor') then
    raise exception 'Only a labor company admin can add crew';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.discoverable)
     and not exists (select 1 from public.gig_applications a join public.gigs g on g.id = a.gig_id where a.user_id = p_user and g.labor_org = p_labor_org) then
    raise exception 'That person is not open to being found';
  end if;
  insert into public.labor_roster (labor_org, user_id) values (p_labor_org, p_user) on conflict do nothing;
end $$;

-- When a spot fills, its gig closes and other applicants hear back.
create or replace function public.trg_gig_filled() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g public.gigs; a record; e public.events;
begin
  if new.status = 'filled' and old.status is distinct from 'filled' then
    select * into g from public.gigs where request_id = new.id and status = 'open';
    if g.id is not null then
      update public.gigs set status = 'filled' where id = g.id;
      select * into e from public.events where id = new.event_id;
      for a in select user_id from public.gig_applications where gig_id = g.id and status = 'applied' loop
        perform public.notify_user(a.user_id, new.event_id, 'gig_closed', 'The ' || new.position || ' gig was filled · ' || e.name, '/gigs');
      end loop;
      update public.gig_applications set status = 'not_selected' where gig_id = g.id and status = 'applied';
    end if;
  end if;
  return new;
end $$;
create trigger gig_filled after update on public.staffing_requests for each row execute function public.trg_gig_filled();

create or replace function public.trg_gig_app_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g public.gigs; r public.staffing_requests; who text;
begin
  if new.status = 'applied' and (tg_op = 'INSERT' or old.status is distinct from 'applied') then
    select * into g from public.gigs where id = new.gig_id;
    select * into r from public.staffing_requests where id = g.request_id;
    select full_name into who from public.profiles where id = new.user_id;
    perform public.notify_org(g.labor_org, g.event_id, 'gig_app', coalesce(who, 'A freelancer') || ' applied for ' || r.position
      || ' · ' || (select name from public.events where id = g.event_id), '/gigs');
  end if;
  return new;
end $$;
create trigger gig_app_notify after insert or update on public.gig_applications for each row execute function public.trg_gig_app_notify();

-- Labor to-do: applicants waiting. Patched into the live action_items() so later edits to it are kept.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('gig_apps' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''gig_apps'', ''Review gig applicants: '' || r.position, e.name, ''/gigs'', r.work_date
    from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id, me
    where g.status = ''open'' and public.is_member(g.labor_org)
      and exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.status = ''applied'')
\1order by 5 nulls last');
    if position('gig_apps' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

-- Applicants' profiles are visible to the labor company they applied to.
alter policy profiles_select on public.profiles using (
  id = auth.uid()
  or exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id where a.user_id = auth.uid() and b.user_id = profiles.id)
  or exists (select 1 from public.labor_roster r where r.user_id = profiles.id and public.is_member(r.labor_org))
  or public.shares_show_as_staff(profiles.id)
  or exists (select 1 from public.gig_applications a join public.gigs g on g.id = a.gig_id where a.user_id = profiles.id and public.is_member(g.labor_org))
);

revoke execute on function public.set_discoverable(boolean), public.find_freelancers(text), public.publish_gig(uuid, numeric, text), public.close_gig(uuid),
  public.open_gigs(), public.apply_gig(uuid, text), public.withdraw_application(uuid), public.select_applicant(uuid, uuid), public.add_to_roster(uuid, uuid) from public, anon;
grant execute on function public.set_discoverable(boolean), public.find_freelancers(text), public.publish_gig(uuid, numeric, text), public.close_gig(uuid),
  public.open_gigs(), public.apply_gig(uuid, text), public.withdraw_application(uuid), public.select_applicant(uuid, uuid), public.add_to_roster(uuid, uuid) to authenticated;
