-- Phase 1d: only production office staff (not in-house technicians) can add positions to a show.

CREATE OR REPLACE FUNCTION public.create_position_request(p_event uuid, p_position_id uuid, p_date date, p_call time without time zone, p_hours numeric, p_headcount integer, p_min_level text, p_req_skills uuid[], p_req_certs uuid[], p_assignment_type text, p_room text, p_extra text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_pos public.av_positions; v_id uuid;
begin
  if public.event_role(p_event) is distinct from 'production'
    or public.is_inhouse_tech((select e.production_org from public.events e where e.id = p_event)) then
    raise exception 'Only production office staff can add positions'; end if;
  select * into v_pos from public.av_positions where id = p_position_id;
  if v_pos.id is null then raise exception 'Choose a position from the directory'; end if;
  if not v_pos.active then raise exception 'That position is no longer active in the directory'; end if;
  if nullif(p_min_level, '') is not null and p_min_level not in ('entry','intermediate','advanced','expert') then raise exception 'Unknown experience level'; end if;
  if nullif(p_assignment_type, '') is not null and p_assignment_type not in ('load_in','setup','rehearsal','show','standby','strike','prep') then raise exception 'Unknown assignment type'; end if;
  insert into public.staffing_requests (event_id, position, position_id, work_date, call_time, hours, headcount, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities)
  values (p_event,
    case when lower(v_pos.acronym) = lower(v_pos.title) then v_pos.title else v_pos.acronym || ' — ' || v_pos.title end,
    v_pos.id, p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1),
    nullif(p_min_level, ''),
    coalesce((select array_agg(s.id) from public.av_skills s where s.id = any(coalesce(p_req_skills, '{}'))), '{}'),
    coalesce((select array_agg(c.id) from public.av_certifications c where c.id = any(coalesce(p_req_certs, '{}'))), '{}'),
    nullif(p_assignment_type, ''), nullif(left(trim(coalesce(p_room, '')), 120), ''), nullif(left(trim(coalesce(p_extra, '')), 1000), ''))
  returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_staffing_request(p_event uuid, p_position text, p_date date, p_call time without time zone, p_hours numeric, p_headcount integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rid uuid;
begin
  if public.event_role(p_event) is distinct from 'production'
    or public.is_inhouse_tech((select e.production_org from public.events e where e.id = p_event)) then
    raise exception 'Only production office staff can add positions'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount)
  values (p_event, trim(p_position), p_date, p_call, coalesce(p_hours,10), greatest(coalesce(p_headcount,1),1)) returning id into rid;
  return rid;
end $function$;
