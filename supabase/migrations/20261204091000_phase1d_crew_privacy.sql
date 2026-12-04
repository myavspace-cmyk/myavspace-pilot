-- Phase 1d: who sees whom on a show's crew list.
-- * Production office staff (admins, labor coordinators, other non-crew members) see every team.
-- * An outside labor company sees only its own crew.
-- * A technician (freelancer or in-house team member) sees only their own bookings.
-- * The planner still sees the confirmed crew (names, positions, call times).
-- Phone numbers follow the same rule (planners and technicians get none).

-- true when the current user is on the production company's own crew (team member, not a coordinator)
create or replace function public.is_inhouse_tech(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $function$
  select not public.is_labor_coordinator(p_org) and exists (select 1 from public.labor_roster r
    where r.labor_org = p_org and r.user_id = (select auth.uid()) and r.staff);
$function$;
revoke execute on function public.is_inhouse_tech(uuid) from public, anon;
grant execute on function public.is_inhouse_tech(uuid) to authenticated;

create or replace function public.event_roster(p_event uuid)
 returns table(offer_id uuid, "position" text, work_date date, call_time time without time zone, hours numeric, crew_name text, status text,
   responded_at timestamp with time zone, team_org uuid, team text)
language plpgsql stable security definer set search_path = '' as $function$
#variable_conflict use_column
declare v_role text := public.event_role(p_event); v_prod uuid; v_all boolean;
begin
  if v_role is null then raise exception 'Not found'; end if;
  select production_org into v_prod from public.events where id = p_event;
  v_all := v_role = 'production' and not public.is_inhouse_tech(v_prod);
  return query
    select o.id, s.position, s.work_date, coalesce(o.call_time, s.call_time), coalesce(o.hours, s.hours), p.full_name,
      case when o.change_pending and o.status = 'confirmed' then 'change pending' else o.status end, o.responded_at,
      s.labor_org, case when s.labor_org = v_prod then 'In-house team' else lo.name end
    from public.offers o join public.staffing_requests s on s.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    left join public.orgs lo on lo.id = s.labor_org
    where o.event_id = p_event and (
      (v_role = 'planner' and o.status = 'confirmed')
      or (o.status <> 'declined' and (v_all
        or (v_role = 'labor' and public.is_member(s.labor_org))
        or o.freelancer_id = (select auth.uid()))))
    order by s.work_date, coalesce(o.call_time, s.call_time), s.position;
end $function$;

create or replace function public.event_crew_contacts(p_event uuid)
 returns table(offer_id uuid, phone text)
language plpgsql stable security definer set search_path = '' as $function$
declare v_role text := public.event_role(p_event); v_prod uuid;
begin
  if v_role not in ('production','labor') then return; end if;
  select production_org into v_prod from public.events where id = p_event;
  if v_role = 'production' and public.is_inhouse_tech(v_prod) then return; end if;
  return query select o.id, p.phone from public.offers o
    join public.profiles p on p.id = o.freelancer_id
    join public.staffing_requests s on s.id = o.request_id
    where o.event_id = p_event and o.status <> 'declined' and (v_role = 'production' or public.is_member(s.labor_org));
end $function$;
