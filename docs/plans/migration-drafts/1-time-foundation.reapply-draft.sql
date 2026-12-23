-- DRAFT ONLY. Run only after the compatibility rollback, with reviewed
-- mapping tables in this same transaction. No implicit zone defaults.
begin;
do $guard$
declare x record; typ text; nn boolean;
begin
  for x in select * from (values
    ('events','time_zone','text',false),
    ('briefs','time_zone','text',false),
    ('staffing_requests','call_fold','text',false),
    ('staffing_requests','call_time','time without time zone',true),
    ('offers','tbd_agreed_at','timestamp with time zone',false)
  ) as expected(tbl,col,typ,nn) loop
    select pg_catalog.format_type(a.atttypid,a.atttypmod), a.attnotnull into typ,nn
      from pg_catalog.pg_attribute a
     where a.attrelid = pg_catalog.to_regclass('public.' || x.tbl)
       and a.attname = x.col and a.attnum > 0 and not a.attisdropped;
    if not found or typ is distinct from x.typ or nn is distinct from x.nn then
      raise exception 'Re-apply refused: unexpected column %.%', x.tbl, x.col;
    end if;
  end loop;
  if not exists (select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.staffing_requests'::regclass
      and conname = 'staffing_requests_call_fold_check'
      and pg_catalog.pg_get_constraintdef(oid) =
          'CHECK ((call_fold = ANY (ARRAY[''first''::text, ''second''::text])))') then
    raise exception 'Re-apply refused: unexpected call_fold constraint';
  end if;
  if to_regprocedure('public.local_instants(date,time,text)') is not null
     or to_regprocedure('public.assert_local_time(date,time,text)') is not null
     or to_regprocedure('public.call_span(date,time,numeric,text,text)') is not null
     or to_regprocedure('public.set_brief_time_zone(uuid,text)') is not null
     or to_regprocedure('public.select_quote_request(uuid,text,boolean)') is not null
     or to_regprocedure('public.create_brief(text,text,text,date,date,integer,text[],date,uuid[],text,text)') is not null
     or exists (select 1 from pg_catalog.pg_trigger where tgname in
       ('events_time_zone_valid','briefs_time_zone_valid') and not tgisinternal) then
    raise exception 'Re-apply refused: D5 objects still present';
  end if;
end $guard$;
alter table public.staffing_requests alter column call_time drop not null;

create or replace function public.trg_valid_time_zone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.time_zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = new.time_zone) then
    raise exception 'Unknown time zone %', new.time_zone;
  end if;
  return new;
end $$;
create trigger events_time_zone_valid before insert or update of time_zone on public.events for each row execute function public.trg_valid_time_zone();
create trigger briefs_time_zone_valid before insert or update of time_zone on public.briefs for each row execute function public.trg_valid_time_zone();


-- Local wall-clock time -> the instants it can mean in the venue's zone (0 in a spring-forward gap, 2 in a fall-back hour).
-- Postgres alone silently shifts gap times and silently picks one instant for ambiguous times; the approved rules don't.
-- DRAFT: discover offsets near the wall date, then round-trip each distinct offset.
-- 209 probes at 15-minute intervals over +/-26h. Validate the supported IANA/date
-- range and minimum offset-regime duration against PostgreSQL tzdata before use.
create or replace function public.local_instants(p_date date, p_call time, p_tz text) returns timestamptz[]
language sql stable set search_path = '' as $$
  with wall as (select p_date + p_call as ts),
  probes as (
    select (wall.ts at time zone 'UTC') + n * interval '15 minutes' as instant
    from wall cross join generate_series(-104, 104) as offsets(n)
    where p_date is not null and p_call is not null and p_tz is not null
  ),
  offsets as (
    select distinct (instant at time zone p_tz) - (instant at time zone 'UTC') as utc_offset from probes
  ),
  candidates as (
    select (wall.ts - offsets.utc_offset) at time zone 'UTC' as instant
    from wall cross join offsets
  )
  select array(select distinct instant from candidates
    where instant at time zone p_tz = (select ts from wall)
    order by instant)
$$;

-- Entry rule (called by create/update_position_request, change_call, send_offer): a gap time is refused, never shifted.
create or replace function public.assert_local_time(p_date date, p_call time, p_tz text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_call is not null and cardinality(public.local_instants(p_date, p_call, p_tz)) = 0 then
    raise exception '% doesn''t exist on % in %; choose a time after the clock change', to_char(p_call, 'HH24:MI'), p_date, p_tz;
  end if;
end $$;

-- Absolute interval of a call: [start, start + elapsed hours). Unknown time = the whole local day (23 or 25 h on DST days).
-- Ambiguous time: p_fold 'first'/'second' pins it (staffing_requests.call_fold); unpinned = conservative, from the first
-- possible start to the last possible end. Callers check assert_local_time first, so a gap never reaches here.
create or replace function public.call_span(p_date date, p_call time, p_hours numeric, p_tz text, p_fold text default null) returns tstzrange
language sql stable security definer set search_path = '' as $$
  with c as (select public.local_instants(p_date, p_call, p_tz) a, make_interval(mins => round(coalesce(p_hours, 0) * 60)::int) d)
  select case
    when p_call is null then tstzrange((p_date::timestamp) at time zone p_tz, ((p_date + 1)::timestamp) at time zone p_tz, '[)')
    when cardinality(c.a) = 2 and p_fold = 'first'  then tstzrange(c.a[1], c.a[1] + c.d, '[)')
    when cardinality(c.a) = 2 and p_fold = 'second' then tstzrange(c.a[2], c.a[2] + c.d, '[)')
    else tstzrange(c.a[1], c.a[cardinality(c.a)] + c.d, '[)') end from c $$;   -- a gap (empty array) gives an unbounded range: blocks, never misses

revoke execute on function public.local_instants(date, time, text), public.assert_local_time(date, time, text) from public, anon, authenticated;
revoke execute on function public.call_span(date, time, numeric, text, text) from public, anon;   -- least privilege (V1 review)
grant execute on function public.call_span(date, time, numeric, text, text) to authenticated;
revoke execute on function public.trg_valid_time_zone() from public, anon, authenticated;            -- trigger only

-- Require a reviewed mapping for every retained event. Never overwrite a
-- conflicting retained value. Mapping tables are supplied in this transaction.
do $guard$
begin
  if exists (select 1 from public.events e left join _tz_mapping m on m.event_id = e.id
             where m.event_id is null or m.time_zone is null
                or (e.time_zone is not null and e.time_zone is distinct from m.time_zone)
                or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = m.time_zone)) then
    raise exception 'Re-apply refused: missing, invalid or conflicting event mapping';
  end if;
  if exists (select 1 from public.briefs b left join _tz_brief_mapping m on m.brief_id = b.id
             where (b.time_zone is not null and (m.brief_id is null or b.time_zone is distinct from m.time_zone))
                or (m.brief_id is not null and (m.time_zone is null or not exists
                    (select 1 from pg_catalog.pg_timezone_names z where z.name = m.time_zone)))) then
    raise exception 'Re-apply refused: invalid or conflicting brief mapping';
  end if;
end $guard$;
update public.events e set time_zone = m.time_zone from _tz_mapping m
 where m.event_id = e.id and e.time_zone is null;
update public.briefs b set time_zone = m.time_zone from _tz_brief_mapping m
 where m.brief_id = b.id and b.time_zone is null;
alter table public.events alter column time_zone set not null;

-- Open briefs keep a null zone until the planner sets one; awarding requires it.

create or replace function public.set_brief_time_zone(p_brief uuid, p_time_zone text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.briefs;
begin
  select * into b from public.briefs where id = p_brief for update;
  if b.id is null or public.is_member(b.planner_org) is not true then raise exception 'Only the planner can change this request'; end if;
  if b.status is distinct from 'open' then raise exception 'Only open requests can change venue time zone'; end if;
  if coalesce(trim(p_time_zone), '') = '' then raise exception 'Pick the venue time zone'; end if;
  if b.time_zone is not null then
    if b.time_zone = trim(p_time_zone) then return; end if;
    raise exception 'This request already has a venue time zone. Change it when you award.';
  end if;
  update public.briefs set time_zone = trim(p_time_zone) where id = p_brief;
end $$;
revoke execute on function public.set_brief_time_zone(uuid, text) from public, anon;
grant execute on function public.set_brief_time_zone(uuid, text) to authenticated;


-- create_brief gains an optional time zone. TRANSITION-SAFE: the old 10-argument version is dropped, and the new one
-- defaults p_time_zone to null, so today's app (10 named arguments) keeps working against this database. A brief
-- without a zone can't be awarded (select_quote_request refuses) until the planner sets it: no Chicago default.
drop function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text);
CREATE OR REPLACE FUNCTION public.create_brief(p_title text, p_venue text, p_city text, p_start date, p_end date, p_headcount integer, p_needs text[], p_deadline date, p_orgs uuid[], p_note text, p_time_zone text default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare porg uuid; bid uuid; o uuid; n int := 0;
begin
  select m.org_id into porg from public.memberships m join public.orgs g on g.id = m.org_id where m.user_id = auth.uid() and g.kind = 'planner' limit 1;
  if porg is null then raise exception 'Only event planners can request quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Name your event'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the event dates'; end if;
  if p_start < public.pilot_today() then raise exception 'The event can''t start in the past'; end if;
  if coalesce(array_length(p_orgs, 1), 0) = 0 then raise exception 'Pick at least one company to ask'; end if;
  insert into public.briefs (planner_org, title, venue, city, start_date, end_date, headcount, needs, deadline, created_by, time_zone)
  values (porg, left(trim(p_title), 120), nullif(trim(p_venue), ''), nullif(trim(p_city), ''), p_start, p_end, p_headcount,
    coalesce(p_needs, '{}'), p_deadline, auth.uid(), nullif(trim(p_time_zone), '')) returning id into bid;
  foreach o in array p_orgs loop
    if exists (select 1 from public.orgs where id = o and kind = 'production' and listed) then
      insert into public.quote_requests (brief_id, production_org, note) values (bid, o, nullif(left(trim(p_note), 1000), '')) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'None of those companies take quote requests'; end if;
  return bid;
end $function$;
revoke execute on function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text, text) from public, anon;
grant execute on function public.create_brief(text, text, text, date, date, integer, text[], date, uuid[], text, text) to authenticated;

-- Awarding copies the brief's zone to the new event.
-- Replace the old signature so PostgREST has one unambiguous RPC.
drop function public.select_quote_request(uuid);
CREATE FUNCTION public.select_quote_request(p_req uuid, p_time_zone text default null, p_confirm_zone_change boolean default false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.quote_requests; b public.briefs; bid uuid; eid uuid; qid uuid; ln jsonb; z text;
begin
  select brief_id into bid from public.quote_requests where id = p_req;
  if bid is null then raise exception 'Only the planner can select a quote'; end if;
  select * into b from public.briefs where id = bid for update;
  if b.id is null or public.is_member(b.planner_org) is not true then raise exception 'Only the planner can select a quote'; end if;
  select * into r from public.quote_requests where id = p_req for update;
  if r.id is null or r.brief_id is distinct from b.id then raise exception 'Quote request changed; refresh and try again'; end if;
  if b.status is distinct from 'open' then raise exception 'You already chose a company for this event'; end if;
  if r.status is distinct from 'quoted' then raise exception 'This company hasn''t sent a quote yet'; end if;
  if p_time_zone is not null then
    z := trim(p_time_zone);
    if z = '' or length(z) > 64 or not exists (select 1 from pg_catalog.pg_timezone_names where name = z) then
      raise exception 'Choose a valid venue time zone';
    end if;
    if b.time_zone is distinct from z then
      if b.time_zone is not null and p_confirm_zone_change is not true then
        raise exception 'This request already has venue time zone %. Confirm to change it.', b.time_zone;
      end if;
      update public.briefs set time_zone = z where id = b.id returning * into b;
    end if;
  end if;
  if b.time_zone is null then raise exception 'Set the venue time zone on this request first'; end if;
  insert into public.events (name, venue, city, start_date, end_date, planner_org, production_org, status, time_zone)
  values (b.title, b.venue, b.city, b.start_date, b.end_date, b.planner_org, r.production_org, 'approved', b.time_zone) returning id into eid;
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
end $function$;
revoke execute on function public.select_quote_request(uuid, text, boolean) from public, anon;
grant execute on function public.select_quote_request(uuid, text, boolean) to authenticated;

-- Positions: a time skipped by the spring clock change is refused; no time = TBD (allowed).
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
  if p_call is not null then perform public.assert_local_time(p_date, p_call, (select e.time_zone from public.events e where e.id = p_event)); end if;  -- null = TBD
  if coalesce(p_hours, 10) < 0.5 or coalesce(p_hours, 10) > 24 then raise exception 'Hours must be between 0.5 and 24'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount)
  values (p_event, trim(p_position), p_date, p_call, coalesce(p_hours,10), greatest(coalesce(p_headcount,1),1)) returning id into rid;
  return rid;
end $function$;

CREATE OR REPLACE FUNCTION public.update_position_request(p_request uuid, p_date date, p_call time without time zone, p_hours numeric, p_headcount integer, p_assignment_type text, p_room text, p_extra text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_call is not null then perform public.assert_local_time(p_date, p_call, e.time_zone); end if;  -- null = TBD
  if p_hours is null or p_hours < 0.5 or p_hours > 24 then raise exception 'Hours must be between 0.5 and 24'; end if;
  if p_headcount is null or p_headcount < 1 or p_headcount > 50 then raise exception 'Need must be between 1 and 50'; end if;
  if nullif(p_assignment_type, '') is not null and p_assignment_type not in ('load_in','setup','rehearsal','show','standby','strike','prep') then
    raise exception 'Unknown assignment type'; end if;
  update public.staffing_requests set work_date = p_date, call_time = p_call, hours = p_hours, headcount = p_headcount,
    assignment_type = nullif(p_assignment_type, ''), room = nullif(left(trim(coalesce(p_room, '')), 120), ''),
    extra_responsibilities = case when r.position_id is null then r.extra_responsibilities else nullif(left(trim(coalesce(p_extra, '')), 1000), '') end
  where id = r.id;
  perform public.log_activity(r.event_id, 'position_edited', r.position || ' · ' || 'now ' || to_char(p_date, 'Mon FMDD') || ', call ' || coalesce(to_char(p_call, 'FMHH12:MI AM'), 'TBD') || ', ' || p_hours || ' h');
end $function$;


-- Additional directory-based creation path, preserved from the pre-D5 definition.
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
  if coalesce(p_hours, 10) < 0.5 or coalesce(p_hours, 10) > 24 then raise exception 'Hours must be between 0.5 and 24'; end if;
  if p_call is not null then
    perform public.assert_local_time(p_date, p_call, (select e.time_zone from public.events e where e.id = p_event));
  end if;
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

-- See the separate data-preserving rollback draft. No SQL execution has been approved.

-- Validate effective offer and changed call times after existing authorization checks.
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
  if p_call is null or p_hours is null or p_hours < 0.5 or p_hours > 24 then raise exception 'Enter a call time and hours between 0.5 and 24'; end if;
  perform public.assert_local_time(r.work_date, p_call, (select e.time_zone from public.events e where e.id = r.event_id));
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
  if coalesce(prev.call_time, r.call_time) is not null then
    perform public.assert_local_time(r.work_date, coalesce(prev.call_time, r.call_time),
      (select e.time_zone from public.events e where e.id = r.event_id));
  end if;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by, call_time, hours, location, replaces)
  values (p_request, r.event_id, p_freelancer, auth.uid(), prev.call_time, prev.hours, prev.location, prev.id)
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid(),
      call_time = excluded.call_time, hours = excluded.hours, location = excluded.location, replaces = excluded.replaces, change_pending = false
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, case when prev.id is null then 'offer_sent' else 'replacement_offer_sent' end, r.position);
  return oid;
end $function$;

-- D2 change-order position path, superseding the D2 definition after D5.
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
  if p_date is null or p_date < e.start_date or p_date > e.end_date then raise exception 'Pick a date within the show'; end if;
  if coalesce(trim(p_position), '') = '' or p_call is null then raise exception 'Enter the position and call time'; end if;
  if coalesce(p_hours, 10) < 0.5 or coalesce(p_hours, 10) > 24 then raise exception 'Hours must be between 0.5 and 24'; end if;
  perform public.assert_local_time(p_date, p_call, e.time_zone);
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, change_id)
  values (c.event_id, trim(p_position), p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1), p_change) returning id into rid;
  perform public.log_activity(c.event_id, 'change_position_added', trim(p_position));
  return rid;
end $function$;

commit;
