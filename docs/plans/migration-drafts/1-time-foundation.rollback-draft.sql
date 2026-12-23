-- DRAFT ONLY. Data-preserving compatibility rollback, NOT a full schema reversal.
-- Source definitions recovered from #84's ordered migrations. Review ACLs and dependencies.
-- Requires the corrected application to be rolled back first. Retains zone, fold and
-- offer metadata columns and their values. Refuses to restore NOT NULL with TBD rows.
-- Future migrations depending on D5 helpers must be reconciled first. No CASCADE.
begin;
do $guard$
begin
  if exists (select 1 from public.staffing_requests where call_time is null) then
    raise exception 'Rollback refused: resolve TBD calls under a separately approved plan';
  end if;
end $guard$;

drop function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text, text);
alter table public.events alter column time_zone drop not null;
alter table public.staffing_requests alter column call_time set not null;

create or replace function public.create_brief(p_title text, p_venue text, p_city text, p_start date, p_end date, p_headcount int,
  p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare porg uuid; bid uuid; o uuid; n int := 0;
begin
  select m.org_id into porg from public.memberships m join public.orgs g on g.id = m.org_id where m.user_id = auth.uid() and g.kind = 'planner' limit 1;
  if porg is null then raise exception 'Only event planners can request quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Name your event'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the event dates'; end if;
  if p_start < public.pilot_today() then raise exception 'The event can''t start in the past'; end if;
  if coalesce(array_length(p_orgs, 1), 0) = 0 then raise exception 'Pick at least one company to ask'; end if;
  insert into public.briefs (planner_org, title, venue, city, start_date, end_date, headcount, needs, deadline, created_by)
  values (porg, left(trim(p_title), 120), nullif(trim(p_venue), ''), nullif(trim(p_city), ''), p_start, p_end, p_headcount,
    coalesce(p_needs, '{}'), p_deadline, auth.uid()) returning id into bid;
  foreach o in array p_orgs loop
    if exists (select 1 from public.orgs where id = o and kind = 'production' and listed) then
      insert into public.quote_requests (brief_id, production_org, note) values (bid, o, nullif(left(trim(p_note), 1000), '')) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'None of those companies take quote requests'; end if;
  return bid;
end $$;

drop function public.select_quote_request(uuid, text, boolean);

create or replace function public.select_quote_request(p_req uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.quote_requests; b public.briefs; eid uuid; qid uuid; ln jsonb;
begin
  select * into r from public.quote_requests where id = p_req for update;
  select * into b from public.briefs where id = r.brief_id for update;
  if r.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can select a quote'; end if;
  if b.status <> 'open' then raise exception 'You already chose a company for this event'; end if;
  if r.status <> 'quoted' then raise exception 'This company hasn''t sent a quote yet'; end if;
  insert into public.events (name, venue, city, start_date, end_date, planner_org, production_org, status)
  values (b.title, b.venue, b.city, b.start_date, b.end_date, b.planner_org, r.production_org, 'approved') returning id into eid;
  ln := jsonb_build_array(jsonb_build_object('label', left(r.quote_scope, 200), 'qty', 1, 'rate', r.quote_total));
  insert into public.quotes (event_id, title, amount, number, rev, lines, subtotal, tax_rate, notes, status, approved_by, approved_at, approved_rev)
  values (eid, 'Quote for ' || b.title, r.quote_total, 'Q-' || nextval('public.quote_no_seq'), 1, ln, r.quote_total, 0, r.quote_scope,
    'approved', auth.uid(), now(), 1) returning id into qid;
  insert into public.quote_revisions (quote_id, event_id, rev, lines, subtotal, tax_rate, amount, notes, created_by)
  values (qid, eid, 1, ln, r.quote_total, 0, r.quote_total, r.quote_scope, auth.uid());
  update public.quote_requests set status = 'selected' where id = p_req;
  update public.quote_requests set status = 'not_selected' where brief_id = b.id and id <> p_req and status in ('requested','quoted');
  update public.briefs set status = 'awarded', awarded_event = eid where id = b.id;
  perform public.log_activity(eid, 'quote_approved', 'Selected from Find AV Services');
  return eid;
end $$;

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

CREATE OR REPLACE FUNCTION public.change_call(p_offer uuid, p_call time without time zone, p_hours numeric, p_location text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.offers; r public.staffing_requests;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null then raise exception 'Booking not found'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  if r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the labor company can change a call'; end if;
  if exists (select 1 from public.orgs where id = r.labor_org and kind = 'production') and not public.is_labor_coordinator(r.labor_org) then
    raise exception 'Only your labor coordinators can manage in-house crew';
  end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed bookings can be changed'; end if;
  if p_call is null or coalesce(p_hours, 0) <= 0 then raise exception 'Enter the new call time and hours'; end if;
  update public.call_changes set response = 'superseded', responded_at = now() where offer_id = p_offer and response = 'pending';
  insert into public.call_changes (offer_id, event_id, prev_call, prev_hours, prev_location, new_call, new_hours, new_location, reason, changed_by)
  values (p_offer, o.event_id,
    coalesce(o.confirmed_call, o.call_time, r.call_time), coalesce(o.confirmed_hours, o.hours, r.hours), coalesce(o.confirmed_location, o.location),
    p_call, p_hours, nullif(trim(p_location), ''), nullif(trim(p_reason), ''), auth.uid());
  update public.offers set
    confirmed_call = coalesce(confirmed_call, call_time, r.call_time),
    confirmed_hours = coalesce(confirmed_hours, hours, r.hours),
    confirmed_location = coalesce(confirmed_location, location),
    call_time = p_call, hours = p_hours, location = nullif(trim(p_location), ''), change_pending = true
  where id = p_offer;
  perform public.log_activity(o.event_id, 'call_changed', r.position);
end $function$;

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

CREATE OR REPLACE FUNCTION public.add_change_position(p_change uuid, p_position text, p_date date, p_call time without time zone, p_hours numeric, p_headcount integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.change_requests; rid uuid; e public.events;
begin
  select * into c from public.change_requests where id = p_change;
  if c.id is null or not public.writes_client_finance(c.event_id) then raise exception 'Only the production company''s office staff can add positions'; end if;
  if c.status <> 'approved' then raise exception 'The planner has not approved this change'; end if;
  select * into e from public.events where id = c.event_id;
  if p_date < e.start_date or p_date > e.end_date then raise exception 'Pick a date within the show'; end if;
  if coalesce(trim(p_position), '') = '' or p_call is null then raise exception 'Enter the position and call time'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, change_id)
  values (c.event_id, trim(p_position), p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1), p_change) returning id into rid;
  perform public.log_activity(c.event_id, 'change_position_added', trim(p_position));
  return rid;
end $function$;

revoke execute on function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text),
  public.select_quote_request(uuid), public.create_staffing_request(uuid, text, date, time, numeric, integer),
  public.update_position_request(uuid, date, time, numeric, integer, text, text, text),
  public.create_position_request(uuid, uuid, date, time, numeric, integer, text, uuid[], uuid[], text, text, text)
  from public, anon;
grant execute on function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text),
  public.select_quote_request(uuid), public.create_staffing_request(uuid, text, date, time, numeric, integer),
  public.update_position_request(uuid, date, time, numeric, integer, text, text, text),
  public.create_position_request(uuid, uuid, date, time, numeric, integer, text, uuid[], uuid[], text, text, text)
  to authenticated;

revoke execute on function public.change_call(uuid, time, numeric, text, text), public.send_offer(uuid, uuid, numeric) from public, anon;
grant execute on function public.change_call(uuid, time, numeric, text, text), public.send_offer(uuid, uuid, numeric) to authenticated;

drop function public.set_brief_time_zone(uuid, text);
drop function public.call_span(date, time, numeric, text, text);
drop function public.assert_local_time(date, time, text);
drop function public.local_instants(date, time, text);
drop trigger events_time_zone_valid on public.events;
drop trigger briefs_time_zone_valid on public.briefs;
drop function public.trg_valid_time_zone();
-- Columns are intentionally retained for recovery and audit. No data is deleted.
commit;
