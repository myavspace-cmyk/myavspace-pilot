-- Phase 1a: internal labor department and split staffing.
--
-- Model
-- * A production company can have a Labor department and a Warehouse department (memberships.department).
--   Labor coordinators are production members in the Labor department, or company admins.
-- * The production company can staff its own shows: a staffing request routed to the production company itself
--   is the "internal" share. Its crew list (labor_roster with labor_org = the production company) holds
--   team members (staff = true) and freelancers the company books directly.
-- * A position can be split by headcount. Each share is its own staffing request row, linked to the row it came
--   from (split_from), with its own labor company, headcount, offers and status. Everything that already works per
--   request (offers, matches, check-in, hours, crew invoices) works per share.
-- * Several outside labor providers can work one show. Each provider sees only its own shares and crew.
-- * A provider can hand back all or part of an unfilled share. It returns to the production company as a draft row
--   for the labor coordinator to send somewhere else.

-- ---------- schema ----------
alter table public.memberships add column if not exists department text
  check (department in ('labor', 'warehouse'));

alter table public.labor_roster add column if not exists staff boolean not null default false;

alter table public.staffing_requests
  add column if not exists split_from uuid references public.staffing_requests on delete set null,
  add column if not exists returned_by_org uuid references public.orgs on delete set null,
  add column if not exists returned_note text,
  add column if not exists returned_at timestamptz;

create index if not exists staffing_requests_split_from_idx on public.staffing_requests (split_from);
create index if not exists staffing_requests_labor_org_idx on public.staffing_requests (labor_org);
create index if not exists staffing_requests_returned_by_org_idx on public.staffing_requests (returned_by_org);

-- ---------- helpers ----------
-- Labor coordinator of a production company: admin, or a member of its Labor department.
create or replace function public.is_labor_coordinator(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and (m.role = 'admin' or m.department = 'labor'));
$$;

-- The signed-in user belongs to an outside company that has a routed share on this show.
create or replace function public.is_event_provider(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staffing_requests r join public.events e on e.id = r.event_id
    where r.event_id = p_event and r.labor_org is not null and r.labor_org <> e.production_org
      and r.status <> 'draft' and public.is_member(r.labor_org));
$$;

-- The signed-in user can manage this booking: the show's production company, or the company that owns its share.
create or replace function public.manages_offer(p_offer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.offers o
    join public.staffing_requests r on r.id = o.request_id
    join public.events e on e.id = o.event_id
    where o.id = p_offer and (public.is_member(e.production_org)
      -- outside providers: only offers their own company sent (a share can be handed back and re-sent elsewhere)
      or (public.is_member(r.labor_org) and exists (select 1 from public.memberships m where m.org_id = r.labor_org and m.user_id = o.sent_by))));
$$;

revoke execute on function public.is_labor_coordinator(uuid), public.is_event_provider(uuid), public.manages_offer(uuid) from public, anon;
grant execute on function public.is_labor_coordinator(uuid), public.is_event_provider(uuid), public.manages_offer(uuid) to authenticated;

-- ---------- who is on a show ----------
create or replace function public.event_role(p_event uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_member(e.planner_org) then 'planner'
    when public.is_member(e.production_org) then 'production'
    when (e.labor_org is not null and public.is_member(e.labor_org)) or public.is_event_provider(e.id) then 'labor'
    when exists (select 1 from public.offers o where o.event_id = e.id and o.freelancer_id = (select auth.uid()) and o.status <> 'declined') then 'freelancer'
  end
  from public.events e where e.id = p_event;
$$;

-- ---------- row rules: each provider sees only its own crew ----------
alter policy offers_select on public.offers using (
  freelancer_id = (select auth.uid()) or public.manages_offer(id)
);

-- Pay: the crew member, and the company that booked them. For the internal share that means the production
-- company's labor coordinators, not every production member.
alter policy offer_pay_select on public.offer_pay using (
  exists (
    select 1 from public.offers o
    join public.staffing_requests s on s.id = o.request_id
    join public.events e on e.id = o.event_id
    where o.id = offer_pay.offer_id
      and (o.freelancer_id = (select auth.uid())
        or (s.labor_org <> e.production_org and public.is_member(s.labor_org)
            and exists (select 1 from public.memberships m where m.org_id = s.labor_org and m.user_id = o.sent_by))
        or (s.labor_org = e.production_org and public.is_labor_coordinator(s.labor_org)))
  )
);

alter policy call_changes_select on public.call_changes using (
  exists (select 1 from public.offers o where o.id = call_changes.offer_id and o.freelancer_id = (select auth.uid()))
  or public.manages_offer(offer_id)
);
alter policy worked_hours_select on public.worked_hours using (
  exists (select 1 from public.offers o where o.id = worked_hours.offer_id and o.freelancer_id = (select auth.uid()))
  or public.manages_offer(offer_id)
);
alter policy attendance_select on public.attendance using (
  exists (select 1 from public.offers o where o.id = attendance.offer_id and o.freelancer_id = (select auth.uid()))
  or public.manages_offer(offer_id)
);
alter policy attendance_log_select on public.attendance_log using (
  exists (select 1 from public.offers o where o.id = attendance_log.offer_id and o.freelancer_id = (select auth.uid()))
  or public.manages_offer(offer_id)
);

-- Show roster: production sees every booking; a provider sees its own bookings plus everyone confirmed.
create or replace function public.event_roster(p_event uuid)
 returns table(offer_id uuid, "position" text, work_date date, call_time time without time zone, hours numeric, crew_name text, status text, responded_at timestamp with time zone)
language plpgsql stable security definer set search_path = '' as $function$
#variable_conflict use_column
declare v_role text := public.event_role(p_event);
begin
  if v_role is null then raise exception 'Not found'; end if;
  return query
    select o.id, s.position, s.work_date, coalesce(o.call_time, s.call_time), coalesce(o.hours, s.hours), p.full_name,
      case when o.change_pending and o.status = 'confirmed' then 'change pending' else o.status end, o.responded_at
    from public.offers o join public.staffing_requests s on s.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    where o.event_id = p_event and (o.status = 'confirmed'
      or (o.status <> 'declined' and (v_role = 'production' or (v_role = 'labor' and public.is_member(s.labor_org)))))
    order by s.work_date, coalesce(o.call_time, s.call_time), s.position;
end $function$;

-- Crew phone numbers: production sees all; a provider sees only its own crew.
create or replace function public.event_crew_contacts(p_event uuid)
 returns table(offer_id uuid, phone text)
language plpgsql stable security definer set search_path = '' as $function$
declare v_role text := public.event_role(p_event);
begin
  if v_role not in ('production','labor') then return; end if;
  return query select o.id, p.phone from public.offers o
    join public.profiles p on p.id = o.freelancer_id
    join public.staffing_requests s on s.id = o.request_id
    where o.event_id = p_event and o.status <> 'declined' and (v_role = 'production' or public.is_member(s.labor_org));
end $function$;

-- ---------- routing and splitting ----------
-- Send a whole draft position to the internal team (the production company itself) or to an outside provider.
create or replace function public.route_staffing(p_request uuid, p_labor_org uuid) returns void
language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; ev public.events; v_kind public.org_kind;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null then raise exception 'Position not found'; end if;
  select * into ev from public.events where id = r.event_id;
  if not public.is_labor_coordinator(ev.production_org) then raise exception 'Only the production company''s labor coordinators can route staffing'; end if;
  if not exists (select 1 from public.quotes where event_id = r.event_id and status = 'approved') then raise exception 'The quote must be approved before staffing is routed'; end if;
  select kind into v_kind from public.orgs where id = p_labor_org;
  if p_labor_org is distinct from ev.production_org and v_kind is distinct from 'labor' then raise exception 'Choose your internal team or a labor company'; end if;
  if r.status <> 'draft' then raise exception 'This position was already routed'; end if;
  -- events.labor_org stays as the show's first outside provider until the app no longer reads it (Phase 1d).
  update public.events set status = 'staffing',
    labor_org = case when labor_org is null and p_labor_org <> ev.production_org then p_labor_org else labor_org end
    where id = r.event_id;
  update public.staffing_requests set labor_org = p_labor_org, status = 'routed', routed_by = auth.uid(), routed_at = now(),
    returned_by_org = null, returned_note = null, returned_at = null
    where id = p_request;
  perform public.log_activity(r.event_id, 'staffing_routed',
    r.position || ' x' || r.headcount || ' to ' || coalesce((select name from public.orgs where id = p_labor_org), 'labor'));
end $function$;

-- Split a draft position: route p_count people to p_labor_org and keep the rest as a draft.
-- Routing the full headcount routes the position as it is. Returns the routed share's id.
create or replace function public.split_staffing(p_request uuid, p_labor_org uuid, p_count int) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; ev public.events; v_new uuid;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null then raise exception 'Position not found'; end if;
  select * into ev from public.events where id = r.event_id;
  if not public.is_labor_coordinator(ev.production_org) then raise exception 'Only the production company''s labor coordinators can split staffing'; end if;
  if r.status <> 'draft' then raise exception 'Only positions not yet sent can be split'; end if;
  if p_count is null or p_count < 1 or p_count > r.headcount then raise exception 'Choose between 1 and % people', r.headcount; end if;
  if p_count = r.headcount then
    perform public.route_staffing(p_request, p_labor_org);
    return p_request;
  end if;
  update public.staffing_requests set headcount = headcount - p_count where id = p_request;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, status, change_id,
    position_id, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities, split_from)
  values (r.event_id, r.position, r.work_date, r.call_time, r.hours, p_count, 'draft', r.change_id,
    r.position_id, r.min_level, r.req_skills, r.req_certs, r.assignment_type, r.room, r.extra_responsibilities, r.id)
  returning id into v_new;
  perform public.route_staffing(v_new, p_labor_org);
  return v_new;
end $function$;

-- A provider hands back p_count unfilled people from its share (all of it when nothing is booked).
-- The returned people come back to the production company as a draft for the labor coordinator to re-route.
create or replace function public.release_staffing(p_request uuid, p_count int, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; ev public.events; v_active int; v_confirmed int; v_back uuid; v_org text;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the company working this position can hand it back'; end if;
  if r.status = 'draft' then raise exception 'This position has not been sent to you'; end if;
  select * into ev from public.events where id = r.event_id;
  select count(*) filter (where status in ('sent','confirmed')), count(*) filter (where status = 'confirmed')
    into v_active, v_confirmed from public.offers where request_id = p_request;
  if p_count is null or p_count < 1 or p_count > r.headcount - v_active then
    raise exception 'You can hand back up to % (people already offered or booked stay with you)', r.headcount - v_active;
  end if;
  select name into v_org from public.orgs where id = r.labor_org;
  if p_count = r.headcount then
    -- Nothing booked or offered: the whole share goes back as it is.
    update public.staffing_requests set status = 'draft', labor_org = null, routed_by = null, routed_at = null,
      returned_by_org = r.labor_org, returned_note = nullif(left(trim(coalesce(p_note, '')), 500), ''), returned_at = now()
      where id = p_request;
    v_back := p_request;
  else
    update public.staffing_requests set headcount = headcount - p_count,
      status = case when v_confirmed >= headcount - p_count then 'filled' else status end
      where id = p_request;
    insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, status, change_id,
      position_id, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities, split_from,
      returned_by_org, returned_note, returned_at)
    values (r.event_id, r.position, r.work_date, r.call_time, r.hours, p_count, 'draft', r.change_id,
      r.position_id, r.min_level, r.req_skills, r.req_certs, r.assignment_type, r.room, r.extra_responsibilities, r.id,
      r.labor_org, nullif(left(trim(coalesce(p_note, '')), 500), ''), now())
    returning id into v_back;
  end if;
  perform public.log_activity(r.event_id, 'staffing_returned', r.position || ' x' || p_count || ' from ' || coalesce(v_org, 'labor'));
  perform public.notify_org(ev.production_org, r.event_id, 'staffing_returned',
    coalesce(v_org, 'A labor company') || ' handed back ' || p_count || ' ' || r.position || ' · ' || ev.name, '/events/' || r.event_id);
  return v_back;
end $function$;

revoke execute on function public.split_staffing(uuid, uuid, int), public.release_staffing(uuid, int, text) from public, anon;
grant execute on function public.split_staffing(uuid, uuid, int), public.release_staffing(uuid, int, text) to authenticated;

-- ---------- offers ----------
-- Unchanged except: on the internal share only labor coordinators send offers.
create or replace function public.send_offer(p_request uuid, p_freelancer uuid, p_pay numeric) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; oid uuid; prev public.offers; v_pos public.av_positions; v_prod uuid;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can send offers'; end if;
  select production_org into v_prod from public.events where id = r.event_id;
  if r.labor_org = v_prod and not public.is_labor_coordinator(v_prod) then raise exception 'Only labor coordinators can send offers for your internal team'; end if;
  if r.status = 'draft' then raise exception 'This position has not been routed yet'; end if;
  if r.status = 'filled' then raise exception 'This position is already filled'; end if;
  if not exists (select 1 from public.labor_roster where labor_org = r.labor_org and user_id = p_freelancer) then raise exception 'That person is not on your crew list'; end if;
  if p_pay is null or p_pay <= 0 then raise exception 'Enter a pay rate'; end if;
  if r.position_id is not null then
    select * into v_pos from public.av_positions where id = r.position_id;
    if v_pos.qualification_required and not public.meets_position_requirements(p_freelancer, r.position_id) then
      raise exception '% requires a verified certification before booking. Self-reported certifications do not count.', r.position;
    end if;
  end if;
  select * into prev from public.offers where request_id = p_request and status = 'unavailable' and freelancer_id <> p_freelancer order by responded_at desc nulls last limit 1;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by, call_time, hours, location, replaces)
  values (p_request, r.event_id, p_freelancer, auth.uid(), prev.call_time, prev.hours, prev.location, prev.id)
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid(),
      call_time = excluded.call_time, hours = excluded.hours, location = excluded.location, replaces = excluded.replaces, change_pending = false
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, case when prev.id is null then 'offer_sent' else 'replacement_offer_sent' end, r.position);
  return oid;
end $function$;

-- ---------- internal crew list ----------
-- Production companies keep a crew list too: team members (their own staff) and freelancers they book directly.
create or replace function public.add_to_roster(p_labor_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  if not exists (select 1 from public.orgs where id = p_labor_org and kind in ('labor','production'))
     or not (public.is_org_admin(p_labor_org) or public.is_labor_coordinator(p_labor_org)) then
    raise exception 'Only a company admin or labor coordinator can add crew';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user and p.discoverable)
     and not exists (select 1 from public.gig_applications a join public.gigs g on g.id = a.gig_id where a.user_id = p_user and g.labor_org = p_labor_org)
     and not exists (select 1 from public.memberships m where m.org_id = p_labor_org and m.user_id = p_user) then
    raise exception 'That person is not open to being found';
  end if;
  insert into public.labor_roster (labor_org, user_id, staff)
  values (p_labor_org, p_user, exists (select 1 from public.memberships m where m.org_id = p_labor_org and m.user_id = p_user))
  on conflict (labor_org, user_id) do nothing;
end $function$;

-- Put one of the company's own members on its crew list as a team member.
create or replace function public.add_team_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  if not exists (select 1 from public.orgs where id = p_org and kind = 'production') then raise exception 'Only production companies have an internal team'; end if;
  if not (public.is_org_admin(p_org) or public.is_labor_coordinator(p_org)) then raise exception 'Only a company admin or labor coordinator can manage the team'; end if;
  if not exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user) then raise exception 'That person is not in your company'; end if;
  insert into public.labor_roster (labor_org, user_id, staff) values (p_org, p_user, true)
  on conflict (labor_org, user_id) do update set staff = true;
end $function$;

-- Set a member's department (Labor or Warehouse, or none). Company admins only.
create or replace function public.set_member_department(p_org uuid, p_user uuid, p_department text) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can set departments'; end if;
  if nullif(p_department, '') is not null and p_department not in ('labor','warehouse') then raise exception 'Unknown department'; end if;
  if nullif(p_department, '') is not null and not exists (select 1 from public.orgs where id = p_org and kind = 'production') then
    raise exception 'Departments are for production companies';
  end if;
  update public.memberships set department = nullif(p_department, '') where org_id = p_org and user_id = p_user;
  if not found then raise exception 'That person is not in your company'; end if;
end $function$;

revoke execute on function public.add_team_member(uuid, uuid), public.set_member_department(uuid, uuid, text) from public, anon;
grant execute on function public.add_team_member(uuid, uuid), public.set_member_department(uuid, uuid, text) to authenticated;

-- Production companies may invite freelancers onto their own crew list.
create or replace function public.create_invite(p_email text, p_full_name text, p_org uuid, p_as_freelancer boolean, p_role text default 'member')
returns void language plpgsql security definer set search_path = '' as $function$
declare k public.org_kind;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only an org admin can invite people'; end if;
  select kind into k from public.orgs where id = p_org;
  if p_as_freelancer and k not in ('labor','production') then raise exception 'Only labor and production companies invite freelancers'; end if;
  if p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  insert into public.pilot_invites (email, full_name, org_id, role, freelancer_of, invited_by)
  values (lower(trim(p_email)), nullif(trim(p_full_name),''),
          case when p_as_freelancer then null else p_org end,
          case when p_role = 'admin' then 'admin' else 'member' end,
          case when p_as_freelancer then p_org else null end, auth.uid())
  on conflict (email) do nothing;
  if not found then raise exception 'That email is already invited'; end if;
end $function$;

-- ---------- places that assumed one labor company per show ----------
create or replace function public.can_see_post(p_org uuid, p_audience text) returns boolean
language sql stable security definer set search_path = '' as $function$
  select p_audience = 'everyone' or public.is_member(p_org)
    or (p_audience = 'crew' and (
      exists (select 1 from public.labor_roster r where r.labor_org = p_org and r.user_id = auth.uid())
      or exists (select 1 from public.offers o join public.events e on e.id = o.event_id join public.staffing_requests s on s.id = o.request_id
                 where o.freelancer_id = auth.uid() and o.status = 'confirmed' and (e.production_org = p_org or s.labor_org = p_org))));
$function$;

create or replace function public.task_assignees(p_org uuid)
 returns table(user_id uuid, full_name text, kind text)
language sql stable security definer set search_path = '' as $function$
  select distinct on (p.id) p.id, p.full_name, x.kind from (
    select m.user_id, 'staff' kind from public.memberships m where m.org_id = p_org
    union all select r.user_id, 'crew' from public.labor_roster r where r.labor_org = p_org
    union all select o.freelancer_id, 'crew' from public.offers o join public.events e on e.id = o.event_id
      join public.staffing_requests s on s.id = o.request_id
      where o.status = 'confirmed' and (e.production_org = p_org or s.labor_org = p_org)
  ) x join public.profiles p on p.id = x.user_id
  where public.is_member(p_org)
  order by p.id, x.kind desc;
$function$;

create or replace function public.save_show_note(p_event uuid, p_well text, p_improve text, p_remember text, p_shared boolean) returns void
language plpgsql security definer set search_path = '' as $function$
declare v_role text := public.event_role(p_event); org uuid; e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or v_role is null or (v_role = 'freelancer' and not exists (select 1 from public.offers o where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed')) then raise exception 'You did not work this show'; end if;
  if e.end_date >= public.pilot_today() then raise exception 'Notes open after the show ends'; end if;
  org := case v_role when 'planner' then e.planner_org when 'production' then e.production_org
    when 'labor' then coalesce(
      (select r.labor_org from public.staffing_requests r where r.event_id = p_event and r.labor_org is not null and r.status <> 'draft' and public.is_member(r.labor_org) limit 1),
      e.labor_org)
    else (select r.labor_org from public.offers o join public.staffing_requests r on r.id = o.request_id
          where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed' limit 1) end;
  insert into public.show_notes (event_id, author, went_well, improve, remember, shared, share_org, updated_at)
  values (p_event, auth.uid(), nullif(left(trim(p_well), 2000), ''), nullif(left(trim(p_improve), 2000), ''), nullif(left(trim(p_remember), 2000), ''), coalesce(p_shared, false), org, now())
  on conflict (event_id, author) do update set went_well = excluded.went_well, improve = excluded.improve, remember = excluded.remember,
    shared = excluded.shared, share_org = excluded.share_org, updated_at = now();
end $function$;

-- New roster column is readable like the others (notes stays private).
grant select (staff) on public.labor_roster to authenticated;
