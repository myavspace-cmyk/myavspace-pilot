-- Office staff can edit a draft crew position before it's sent to anyone.
create or replace function public.update_position_request(p_request uuid, p_date date, p_call time, p_hours numeric, p_headcount int,
  p_assignment_type text, p_room text, p_extra text)
returns void language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; e public.events;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null then raise exception 'Position not found'; end if;
  select * into e from public.events where id = r.event_id;
  if public.event_role(r.event_id) is distinct from 'production' or public.is_inhouse_tech(e.production_org) then
    raise exception 'Only production office staff can edit positions'; end if;
  if r.status <> 'draft' then raise exception 'This position was already sent. Change the call on each booking instead.'; end if;
  if exists (select 1 from public.offers o where o.request_id = r.id) then raise exception 'This position already has offers, so it can''t be edited'; end if;
  if p_date is null or p_date < e.start_date or p_date > e.end_date then raise exception 'Pick a date during the show'; end if;
  if p_call is null then raise exception 'Enter a call time'; end if;
  if p_hours is null or p_hours <= 0 or p_hours > 24 then raise exception 'Hours must be between 0.5 and 24'; end if;
  if p_headcount is null or p_headcount < 1 or p_headcount > 50 then raise exception 'Need must be between 1 and 50'; end if;
  if nullif(p_assignment_type, '') is not null and p_assignment_type not in ('load_in','setup','rehearsal','show','standby','strike','prep') then
    raise exception 'Unknown assignment type'; end if;
  update public.staffing_requests set work_date = p_date, call_time = p_call, hours = p_hours, headcount = p_headcount,
    assignment_type = nullif(p_assignment_type, ''), room = nullif(left(trim(coalesce(p_room, '')), 120), ''),
    extra_responsibilities = case when r.position_id is null then r.extra_responsibilities else nullif(left(trim(coalesce(p_extra, '')), 1000), '') end
  where id = r.id;
  perform public.log_activity(r.event_id, 'position_edited', r.position || ' · ' || 'now ' || to_char(p_date, 'Mon FMDD') || ', call ' || to_char(p_call, 'FMHH12:MI AM') || ', ' || p_hours || ' h');
end $function$;
revoke execute on function public.update_position_request(uuid, date, time, numeric, int, text, text, text) from public, anon;
grant execute on function public.update_position_request(uuid, date, time, numeric, int, text, text, text) to authenticated;
