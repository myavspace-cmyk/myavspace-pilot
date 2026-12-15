-- Phase 1d: roster, calendar, check-in and hours on shows with several labor teams.
-- * The show roster says which team each person is with (In-house team or the outside company).
--   Everyone on the show still sees the confirmed crew list; pay, phone numbers and hours stay private.
-- * Check-in: in-house crew are no longer listed twice (once under production, once as a "labor" team).
-- * Labor coordinators can assign the production company's show-day lead, not only admins.

drop function if exists public.event_roster(uuid);
create function public.event_roster(p_event uuid)
 returns table(offer_id uuid, "position" text, work_date date, call_time time without time zone, hours numeric, crew_name text, status text,
   responded_at timestamp with time zone, team_org uuid, team text)
language plpgsql stable security definer set search_path = '' as $function$
#variable_conflict use_column
declare v_role text := public.event_role(p_event); v_prod uuid;
begin
  if v_role is null then raise exception 'Not found'; end if;
  select production_org into v_prod from public.events where id = p_event;
  return query
    select o.id, s.position, s.work_date, coalesce(o.call_time, s.call_time), coalesce(o.hours, s.hours), p.full_name,
      case when o.change_pending and o.status = 'confirmed' then 'change pending' else o.status end, o.responded_at,
      s.labor_org, case when s.labor_org = v_prod then 'In-house team' else lo.name end
    from public.offers o join public.staffing_requests s on s.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    left join public.orgs lo on lo.id = s.labor_org
    where o.event_id = p_event and (o.status = 'confirmed'
      or (o.status <> 'declined' and (v_role = 'production' or (v_role = 'labor' and public.is_member(s.labor_org)))))
    order by s.work_date, coalesce(o.call_time, s.call_time), s.position;
end $function$;
revoke execute on function public.event_roster(uuid) from public, anon;
grant execute on function public.event_roster(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.checkin_scopes(p_event uuid)
 RETURNS TABLE(work_date date, scope_org uuid, scope_name text, scope_kind text, lead_user uuid, lead_name text, can_assign boolean, is_lead boolean, crew integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      select d.work_date, d.labor_org, 'labor', d.n from d where d.labor_org is not null and d.labor_org <> e.production_org
    )
    select s.work_date, s.scope, o.name, s.kind, l.lead_user, p.full_name, (public.is_org_admin(s.scope) or (s.kind = 'production' and public.is_labor_coordinator(s.scope))), coalesce(l.lead_user = auth.uid(), false), s.n
    from s join public.orgs o on o.id = s.scope
    left join public.show_leads l on l.event_id = p_event and l.work_date = s.work_date and l.scope_org = s.scope
    left join public.profiles p on p.id = l.lead_user
    where public.is_member(s.scope) or l.lead_user = auth.uid()
    order by 1, 4 desc, 3;
end $function$;

CREATE OR REPLACE FUNCTION public.lead_candidates(p_event uuid, p_date date, p_scope uuid)
 RETURNS TABLE(user_id uuid, full_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not (public.is_org_admin(p_scope) or (exists (select 1 from public.orgs x where x.id = p_scope and x.kind = 'production') and public.is_labor_coordinator(p_scope))) then raise exception 'Only an admin or labor coordinator of that company can assign a lead'; end if;
  return query
    select distinct p.id, p.full_name from public.profiles p
    where p.id in (select m.user_id from public.memberships m where m.org_id = p_scope)
       or p.id in (select o.freelancer_id from public.offers o join public.staffing_requests r on r.id = o.request_id
                   where o.event_id = p_event and r.work_date = p_date and r.labor_org = p_scope and o.status = 'confirmed')
    order by 2;
end $function$;

CREATE OR REPLACE FUNCTION public.assign_lead(p_event uuid, p_date date, p_scope uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Show not found'; end if;
  if not (p_scope = e.production_org or exists (select 1 from public.staffing_requests r where r.event_id = p_event and r.work_date = p_date and r.labor_org = p_scope)) then
    raise exception 'That company is not working this show date';
  end if;
  if not (public.is_org_admin(p_scope) or (exists (select 1 from public.orgs x where x.id = p_scope and x.kind = 'production') and public.is_labor_coordinator(p_scope))) then raise exception 'Only an admin or labor coordinator of that company can assign a lead'; end if;
  if not exists (select 1 from public.lead_candidates(p_event, p_date, p_scope) c where c.user_id = p_user) then
    raise exception 'Pick someone from your company or crew confirmed that day';
  end if;
  insert into public.show_leads (event_id, work_date, scope_org, lead_user, assigned_by) values (p_event, p_date, p_scope, p_user, auth.uid())
  on conflict (event_id, work_date, scope_org) do update set lead_user = excluded.lead_user, assigned_by = excluded.assigned_by, assigned_at = now();
  perform public.log_activity(p_event, 'lead_assigned', to_char(p_date, 'Mon DD'));
end $function$;
