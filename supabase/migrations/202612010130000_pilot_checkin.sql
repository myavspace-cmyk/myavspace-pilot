-- Phase 5: lead-managed crew check-in, sign-in sheets and signed sheet uploads.
insert into public.pilot_settings (key, value) values ('allow_early_checkin', 'true'), ('timezone', 'America/Chicago') on conflict (key) do nothing;

-- One lead per show date and scope. Scope = the production company (covers all crew that date)
-- or a labor company (covers its own crew).
create table if not exists public.show_leads (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  work_date date not null,
  scope_org uuid not null references public.orgs on delete cascade,
  lead_user uuid not null references auth.users on delete cascade,
  assigned_by uuid references auth.users,
  assigned_at timestamptz not null default now(),
  unique (event_id, work_date, scope_org)
);
alter table public.show_leads enable row level security;
create policy show_leads_select on public.show_leads for select to authenticated using (public.can_view_event(event_id));

create table if not exists public.attendance (
  offer_id uuid primary key references public.offers on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  time_in time, time_out time,
  in_by uuid references auth.users, out_by uuid references auth.users,
  in_source text check (in_source in ('app','paper','correction')),
  out_source text check (out_source in ('app','paper','correction')),
  updated_at timestamptz not null default now()
);
alter table public.attendance enable row level security;
create policy attendance_select on public.attendance for select to authenticated using (
  exists (select 1 from public.offers o where o.id = attendance.offer_id and o.freelancer_id = auth.uid())
  or public.event_role(event_id) in ('production','labor')
);

create table if not exists public.attendance_log (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  action text not null check (action in ('in','out','correction','paper')),
  old_in time, old_out time, new_in time, new_out time,
  reason text,
  by_user uuid references auth.users,
  at timestamptz not null default now()
);
alter table public.attendance_log enable row level security;
create policy attendance_log_select on public.attendance_log for select to authenticated using (
  exists (select 1 from public.offers o where o.id = attendance_log.offer_id and o.freelancer_id = auth.uid())
  or public.event_role(event_id) in ('production','labor')
);

alter table public.event_files add column if not exists sheet_date date, add column if not exists sheet_scope uuid references public.orgs;

-- Is the caller the assigned lead covering this booking?
create or replace function public.lead_covers(p_offer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.offers o
    join public.staffing_requests r on r.id = o.request_id
    join public.events e on e.id = o.event_id
    join public.show_leads l on l.event_id = o.event_id and l.work_date = r.work_date
    where o.id = p_offer and l.lead_user = auth.uid() and (l.scope_org = e.production_org or l.scope_org = r.labor_org)
  );
$$;

create or replace function public.pilot_now_time() returns time
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago'))::time(0);
$$;
create or replace function public.pilot_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago'))::date;
$$;

-- Who can lead a scope on a date: members of the scope org, plus (for a labor scope) its crew confirmed that date.
create or replace function public.lead_candidates(p_event uuid, p_date date, p_scope uuid)
returns table (user_id uuid, full_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_org_admin(p_scope) then raise exception 'Only an admin of that company can assign a lead'; end if;
  return query
    select distinct p.id, p.full_name from public.profiles p
    where p.id in (select m.user_id from public.memberships m where m.org_id = p_scope)
       or p.id in (select o.freelancer_id from public.offers o join public.staffing_requests r on r.id = o.request_id
                   where o.event_id = p_event and r.work_date = p_date and r.labor_org = p_scope and o.status = 'confirmed')
    order by 2;
end $$;

create or replace function public.assign_lead(p_event uuid, p_date date, p_scope uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Show not found'; end if;
  if not (p_scope = e.production_org or exists (select 1 from public.staffing_requests r where r.event_id = p_event and r.work_date = p_date and r.labor_org = p_scope)) then
    raise exception 'That company is not working this show date';
  end if;
  if not public.is_org_admin(p_scope) then raise exception 'Only an admin of that company can assign a lead'; end if;
  if not exists (select 1 from public.lead_candidates(p_event, p_date, p_scope) c where c.user_id = p_user) then
    raise exception 'Pick someone from your company or crew confirmed that day';
  end if;
  insert into public.show_leads (event_id, work_date, scope_org, lead_user, assigned_by) values (p_event, p_date, p_scope, p_user, auth.uid())
  on conflict (event_id, work_date, scope_org) do update set lead_user = excluded.lead_user, assigned_by = excluded.assigned_by, assigned_at = now();
  perform public.log_activity(p_event, 'lead_assigned', to_char(p_date, 'Mon DD'));
end $$;

-- Check-in scopes the caller can see on a show: one row per date and scope.
create or replace function public.checkin_scopes(p_event uuid)
returns table (work_date date, scope_org uuid, scope_name text, scope_kind text, lead_user uuid, lead_name text, can_assign boolean, is_lead boolean, crew int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or not public.can_view_event(p_event) then raise exception 'Not found'; end if;
  return query
    with d as (
      select r.work_date, r.labor_org, count(*) filter (where o.status = 'confirmed')::int n
      from public.staffing_requests r join public.offers o on o.request_id = r.id
      where r.event_id = p_event group by 1, 2 having count(*) filter (where o.status = 'confirmed') > 0
    ), s as (
      select d.work_date, e.production_org scope, 'production'::text kind, sum(d.n)::int n from d group by 1
      union all
      select d.work_date, d.labor_org, 'labor', d.n from d where d.labor_org is not null
    )
    select s.work_date, s.scope, o.name, s.kind, l.lead_user, p.full_name, public.is_org_admin(s.scope), coalesce(l.lead_user = auth.uid(), false), s.n
    from s join public.orgs o on o.id = s.scope
    left join public.show_leads l on l.event_id = p_event and l.work_date = s.work_date and l.scope_org = s.scope
    left join public.profiles p on p.id = l.lead_user
    where public.is_member(s.scope) or l.lead_user = auth.uid()
    order by 1, 4 desc, 3;
end $$;

-- Crew list for one date and scope, for check-in and the printed sheet.
create or replace function public.attendance_sheet(p_event uuid, p_date date, p_scope uuid)
returns table (offer_id uuid, crew_name text, "position" text, labor_name text, call_time time, hours numeric, time_in time, time_out time, in_source text, out_source text, edited boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Not found'; end if;
  if not (public.is_member(p_scope) or exists (select 1 from public.show_leads l where l.event_id = p_event and l.work_date = p_date and l.scope_org = p_scope and l.lead_user = auth.uid())) then
    raise exception 'Not found';
  end if;
  return query
    select o.id, p.full_name, r.position, lo.name, coalesce(o.call_time, r.call_time), coalesce(o.hours, r.hours),
      a.time_in, a.time_out, a.in_source, a.out_source,
      exists (select 1 from public.attendance_log g where g.offer_id = o.id and g.action in ('correction','paper'))
    from public.offers o join public.staffing_requests r on r.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    left join public.orgs lo on lo.id = r.labor_org
    left join public.attendance a on a.offer_id = o.id
    where o.event_id = p_event and r.work_date = p_date and o.status = 'confirmed'
      and (p_scope = e.production_org or r.labor_org = p_scope)
    order by coalesce(o.call_time, r.call_time), r.position, p.full_name;
end $$;

create or replace function public.record_attendance(p_offer uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; a public.attendance; early boolean; t time := public.pilot_now_time();
begin
  select * into o from public.offers where id = p_offer;
  if o.id is null or not public.lead_covers(p_offer) then raise exception 'Only the assigned lead can check crew in or out'; end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed crew can be checked in'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  select value = 'true' into early from public.pilot_settings where key = 'allow_early_checkin';
  if r.work_date > public.pilot_today() and not coalesce(early, false) then raise exception 'Check-in opens on show day'; end if;
  select * into a from public.attendance where offer_id = p_offer for update;
  if p_action = 'in' then
    if a.time_in is not null then raise exception 'Already checked in'; end if;
    insert into public.attendance (offer_id, event_id, time_in, in_by, in_source) values (p_offer, o.event_id, t, auth.uid(), 'app')
    on conflict (offer_id) do update set time_in = t, in_by = auth.uid(), in_source = 'app', updated_at = now();
  elsif p_action = 'out' then
    if a.time_in is null then raise exception 'Check in first'; end if;
    if a.time_out is not null then raise exception 'Already checked out'; end if;
    update public.attendance set time_out = t, out_by = auth.uid(), out_source = 'app', updated_at = now() where offer_id = p_offer;
  else raise exception 'Unknown action';
  end if;
  insert into public.attendance_log (offer_id, event_id, action, old_in, old_out, new_in, new_out, by_user)
  values (p_offer, o.event_id, p_action, a.time_in, a.time_out, case when p_action = 'in' then t else a.time_in end, case when p_action = 'out' then t end, auth.uid());
end $$;

-- Fix times or enter paper sign-in sheet times. Corrections need a reason; history keeps the original.
create or replace function public.correct_attendance(p_offer uuid, p_in time, p_out time, p_reason text, p_paper boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; a public.attendance; src text := case when p_paper then 'paper' else 'correction' end;
begin
  select * into o from public.offers where id = p_offer;
  if o.id is null or not public.lead_covers(p_offer) then raise exception 'Only the assigned lead can change check-in times'; end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed crew can be checked in'; end if;
  if p_in is null then raise exception 'Enter a time in'; end if;
  if not p_paper and coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the correction'; end if;
  select * into a from public.attendance where offer_id = p_offer for update;
  insert into public.attendance (offer_id, event_id, time_in, time_out, in_by, out_by, in_source, out_source)
  values (p_offer, o.event_id, p_in, p_out, auth.uid(), case when p_out is not null then auth.uid() end, src, case when p_out is not null then src end)
  on conflict (offer_id) do update set time_in = p_in, time_out = p_out, in_by = auth.uid(), out_by = case when p_out is not null then auth.uid() end,
    in_source = src, out_source = case when p_out is not null then src end, updated_at = now();
  insert into public.attendance_log (offer_id, event_id, action, old_in, old_out, new_in, new_out, reason, by_user)
  values (p_offer, o.event_id, case when p_paper then 'paper' else 'correction' end, a.time_in, a.time_out, p_in, p_out,
    coalesce(nullif(trim(p_reason), ''), 'Paper sign-in sheet'), auth.uid());
end $$;

revoke execute on function public.lead_covers(uuid), public.pilot_now_time(), public.pilot_today(),
  public.lead_candidates(uuid, date, uuid), public.assign_lead(uuid, date, uuid, uuid), public.checkin_scopes(uuid),
  public.attendance_sheet(uuid, date, uuid), public.record_attendance(uuid, text), public.correct_attendance(uuid, time, time, text, boolean) from public, anon;
grant execute on function public.lead_covers(uuid), public.pilot_now_time(), public.pilot_today(),
  public.lead_candidates(uuid, date, uuid), public.assign_lead(uuid, date, uuid, uuid), public.checkin_scopes(uuid),
  public.attendance_sheet(uuid, date, uuid), public.record_attendance(uuid, text), public.correct_attendance(uuid, time, time, text, boolean) to authenticated;
