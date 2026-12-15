-- Stage 1: time foundation and TBD calls. EXECUTABLE DRAFT (not applied anywhere but a throwaway local full schema).
-- Owner decisions 2 and 3 (#12 7722109781). Depends on: nothing (after migration 0). Apply as ONE transaction, preceded in the
-- same transaction by the reviewed mapping file, which must create and fill: _tz_mapping(event_id uuid, time_zone text) and
-- _tz_brief_mapping(brief_id uuid, time_zone text) for briefs still open (so they stay awardable).
-- Preflight inside: stops if any event lacks a reviewed zone or a zone is invalid. No defaults.

alter table public.events add column time_zone text;
alter table public.briefs add column time_zone text;
alter table public.staffing_requests add column call_fold text check (call_fold in ('first', 'second'));
alter table public.staffing_requests alter column call_time drop not null;            -- TBD calls (decision 2)
alter table public.offers add column tbd_agreed_at timestamptz;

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
create or replace function public.local_instants(p_date date, p_call time, p_tz text) returns timestamptz[]
language sql stable set search_path = '' as $$
  with t as (select (p_date + p_call) as ts, ((p_date + p_call) at time zone p_tz) as u)
  select array(select x from (values (t.u - interval '1 hour'), (t.u), (t.u + interval '1 hour')) v(x)
               where (x at time zone p_tz) = t.ts order by x) from t $$;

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
language sql stable set search_path = '' as $$
  with c as (select public.local_instants(p_date, p_call, p_tz) a, make_interval(mins => round(coalesce(p_hours, 0) * 60)::int) d)
  select case
    when p_call is null then tstzrange((p_date::timestamp) at time zone p_tz, ((p_date + 1)::timestamp) at time zone p_tz, '[)')
    when cardinality(c.a) = 2 and p_fold = 'first'  then tstzrange(c.a[1], c.a[1] + c.d, '[)')
    when cardinality(c.a) = 2 and p_fold = 'second' then tstzrange(c.a[2], c.a[2] + c.d, '[)')
    else tstzrange(c.a[1], c.a[cardinality(c.a)] + c.d, '[)') end from c $$;   -- a gap (empty array) gives an unbounded range: blocks, never misses

revoke execute on function public.local_instants(date, time, text), public.assert_local_time(date, time, text) from public, anon;
revoke execute on function public.call_span(date, time, numeric, text, text) from public, anon;   -- least privilege (V1 review)
grant execute on function public.call_span(date, time, numeric, text, text) to authenticated;
revoke execute on function public.trg_valid_time_zone() from public, anon, authenticated;            -- trigger only

-- Backfill from the reviewed mapping (_tz_mapping, loaded in the same transaction), then the preflight.
update public.events e set time_zone = m.time_zone from _tz_mapping m where m.event_id = e.id;
update public.briefs b set time_zone = m.time_zone from _tz_brief_mapping m where m.brief_id = b.id;
do $$ declare n int; begin
  select count(*) into n from public.events where time_zone is null;
  if n > 0 then raise exception 'Time-zone preflight failed: % event(s) without a reviewed time zone', n; end if;
end $$;
alter table public.events alter column time_zone set not null;
-- Open briefs keep a null zone until the planner sets one; awarding requires it.

create or replace function public.set_brief_time_zone(p_brief uuid, p_time_zone text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.briefs;
begin
  select * into b from public.briefs where id = p_brief for update;
  if b.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can change this request'; end if;
  if coalesce(trim(p_time_zone), '') = '' then raise exception 'Pick the venue time zone'; end if;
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
CREATE OR REPLACE FUNCTION public.select_quote_request(p_req uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.quote_requests; b public.briefs; eid uuid; qid uuid; ln jsonb;
begin
  select * into r from public.quote_requests where id = p_req for update;
  select * into b from public.briefs where id = r.brief_id for update;
  if r.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can select a quote'; end if;
  if b.status <> 'open' then raise exception 'You already chose a company for this event'; end if;
  if r.status <> 'quoted' then raise exception 'This company hasn''t sent a quote yet'; end if;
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

-- ROLLBACK (one transaction): restore create_brief (10 args), select_quote_request, create_staffing_request and
-- update_position_request from their migrations; drop set_brief_time_zone, call_span, assert_local_time, local_instants,
-- trg_valid_time_zone and the two triggers; drop columns events.time_zone, briefs.time_zone, staffing_requests.call_fold,
-- offers.tbd_agreed_at; restore call_time NOT NULL only if no TBD rows exist (the script checks and stops otherwise).
