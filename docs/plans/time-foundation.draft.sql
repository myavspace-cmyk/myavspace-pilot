-- DRAFT ONLY: NOT A MIGRATION. Migration 1: time foundation. No extension needed. Verified in a throwaway local
-- Postgres 16 (functions) and against the pilot's events (read-only lookup); never applied.

-- Venue time zone (IANA). Calls are local wall-clock times at the venue.
-- NO DEFAULT (owner decision 3). Existing events get the reviewed mapping below; the migration stops if any is unmapped.
alter table public.events add column time_zone text;
alter table public.briefs add column time_zone text;            -- the planner picks it on the brief; carried to the event on award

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

-- Reviewed mapping (docs/plans/time-zone-mapping.md). Owner/venue confirmation required before this runs.
update public.events e set time_zone = m.tz from (values
  ('275212cc', 'America/Chicago'),   -- Fall Client Mixer, Lakeshore Loft, Chicago, IL
  ('afceb24c', 'America/Chicago'),   -- Harborview Leadership Retreat, Chicago, IL
  ('7ae7df1c', 'America/Chicago'),   -- Northwind Partner Summit, Chicago, IL
  ('c814d57d', 'America/Chicago'),   -- Riverside Tech Expo, Chicago, IL
  ('f75f4c9c', 'America/Chicago'),   -- Maple Leaf Awards Night, Chicago, IL
  ('07b25c70', 'America/Denver'),    -- Cedar Point Gala, The Granary Ballroom, Denver, CO
  ('266ac6b3', 'America/Chicago')    -- Lakeview Product Launch, Riverside Pavilion, Austin, TX (Central)
) as m(id8, tz) where left(e.id::text, 8) = m.id8;
-- Preflight: every event mapped, every id prefix unique; otherwise stop (nothing is defaulted).
do $$ begin
  if exists (select 1 from public.events where time_zone is null) then
    raise exception 'Time-zone preflight failed: % event(s) without a reviewed time zone', (select count(*) from public.events where time_zone is null);
  end if;
  if (select count(*) from public.events) <> (select count(distinct left(id::text, 8)) from public.events) then
    raise exception 'Time-zone preflight failed: event id prefixes are not unique; map by full id';
  end if;
end $$;
alter table public.events alter column time_zone set not null;
-- New events: select_quote_request copies briefs.time_zone (required at award: 'Pick the venue time zone first').
-- Briefs: create_brief gains p_time_zone (required); the app suggests one from the city, the planner confirms.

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

-- Pins an ambiguous call (only meaningful in the fall-back hour); set by production on the position.
alter table public.staffing_requests add column call_fold text check (call_fold in ('first', 'second'));


-- TBD calls (owner decision 2): allowed, with conservative protection (whole local day) and explicit agreement.
alter table public.staffing_requests alter column call_time drop not null;
alter table public.offers add column tbd_agreed_at timestamptz;
--   respond_offer(p_offer, p_accept, p_tbd_agree boolean default false): accepting an offer whose call has no time requires
--     p_tbd_agree = true ('This call has no time yet. Confirm you accept a call time to be announced.'); stores tbd_agreed_at.
--   When a time is later set on a TBD booking (change_call or update_position_request), the booking goes to
--     change_pending and the technician confirms it through the existing respond_call_change flow; until then it still
--     blocks the whole day (call_span with p_call null).

-- ROLLBACK: drop triggers events_time_zone_valid, briefs_time_zone_valid; drop functions trg_valid_time_zone,
-- call_span(date, time, numeric, text, text), assert_local_time, local_instants; drop columns events.time_zone,
-- briefs.time_zone, staffing_requests.call_fold, offers.tbd_agreed_at. call_time NOT NULL can only be restored if no TBD
-- positions exist (the rollback script checks and stops otherwise).

-- Executable versions verified on the full schema: docs/plans/migration-drafts/1-time-foundation.sql and 2-booking.sql in PR #46.
