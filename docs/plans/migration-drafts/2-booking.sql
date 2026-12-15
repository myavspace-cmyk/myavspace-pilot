-- Stage 2: booking protection and enforcement. EXECUTABLE DRAFT (throwaway local full schema only). Owner-approved design
-- (#12 7720697234; decisions 2 and 4 in 7722109781). Depends on stage 1. Apply as ONE transaction.
-- REQUIRES SEPARATE APPROVAL before it can run anywhere real: installing btree_gist (architecture approved, installation not).
-- Cancellation fees: NOT included. Policies carry no fee values ("pending-approval"); nothing computes or charges a fee.

create extension if not exists btree_gist with schema extensions;   -- APPROVAL REQUIRED (installation). Free; Supabase-supported (pilot: 1.7 available). In the extensions schema, not public (Supabase advisor rule).

-- Offer expiry windows: platform defaults (approved) + per-company overrides within bounds.
create table public.platform_offer_expiry (
  urgency text primary key check (urgency in ('standard', 'upcoming', 'urgent', 'emergency')),
  minutes int not null check (minutes between 15 and 10080));
insert into public.platform_offer_expiry values ('standard', 2880), ('upcoming', 1440), ('urgent', 240), ('emergency', 30);
create table public.offer_expiry_settings (
  labor_org uuid not null references public.orgs(id) on delete cascade,
  urgency text not null references public.platform_offer_expiry(urgency),
  minutes int not null check (minutes between 15 and 10080),
  primary key (labor_org, urgency));
alter table public.platform_offer_expiry enable row level security;
alter table public.offer_expiry_settings enable row level security;
revoke all on public.platform_offer_expiry, public.offer_expiry_settings from anon, authenticated;
grant select on public.platform_offer_expiry, public.offer_expiry_settings to authenticated;
create policy platform_expiry_select on public.platform_offer_expiry for select to authenticated using (true);
create policy expiry_settings_select on public.offer_expiry_settings for select to authenticated using (public.is_member(labor_org));
create or replace function public.set_offer_expiry(p_org uuid, p_urgency text, p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change this'; end if;
  if p_minutes is null then delete from public.offer_expiry_settings where labor_org = p_org and urgency = p_urgency; return; end if;
  insert into public.offer_expiry_settings values (p_org, p_urgency, p_minutes)
  on conflict (labor_org, urgency) do update set minutes = excluded.minutes;
end $$;
revoke execute on function public.set_offer_expiry(uuid, text, int) from public, anon;
grant execute on function public.set_offer_expiry(uuid, text, int) to authenticated;

-- Cancellation policies: versioned, platform default + company versions. Tier FEE VALUES ARE NOT SET (legal review).
create table public.cancellation_policies (
  id uuid primary key default gen_random_uuid(),
  labor_org uuid references public.orgs(id) on delete cascade,      -- null = platform default
  version int not null, name text not null,
  tiers jsonb not null,                                             -- [{"notice_hours": 72, "pay": "pending-approval"}, ...]
  effective_at timestamptz not null default now(), created_by uuid default auth.uid(),
  unique (labor_org, version));
alter table public.cancellation_policies enable row level security;
revoke all on public.cancellation_policies from anon, authenticated;
grant select on public.cancellation_policies to authenticated;
create policy cancellation_policies_select on public.cancellation_policies for select to authenticated
  using (labor_org is null or public.is_member(labor_org));
insert into public.cancellation_policies (labor_org, version, name, tiers) values
  (null, 1, 'Platform default (fee values pending legal review)',
   '[{"notice_hours": 72, "pay": "pending-approval"}, {"notice_hours": 24, "pay": "pending-approval"}, {"notice_hours": 0, "pay": "pending-approval"}]');

-- Offers: urgency, expiry, accepted terms, cancellation record. New statuses expired / cancelled.
alter table public.offers
  add column urgency text not null default 'standard' check (urgency in ('standard', 'upcoming', 'urgent', 'emergency')),
  add column expires_at timestamptz,
  add column cancellation_terms jsonb,
  add column terms_accepted_at timestamptz,
  add column cancelled_at timestamptz, add column cancelled_by uuid, add column cancel_side text check (cancel_side in ('company', 'crew')),
  add column cancel_reason text check (length(cancel_reason) <= 500), add column cancel_notice_hours numeric;
alter table public.offers drop constraint offers_status_check;
alter table public.offers add constraint offers_status_check check (status in ('sent', 'confirmed', 'declined', 'unavailable', 'expired', 'cancelled'));
create index offers_sent_expiry on public.offers (expires_at) where status = 'sent' and expires_at is not null;

-- Standby crew per position (ordered).
create table public.staffing_standby (
  request_id uuid not null references public.staffing_requests(id) on delete cascade,
  freelancer_id uuid not null references auth.users(id) on delete cascade,
  rank int not null default 1, added_by uuid default auth.uid(), added_at timestamptz not null default now(),
  primary key (request_id, freelancer_id));
alter table public.staffing_standby enable row level security;
revoke all on public.staffing_standby from anon, authenticated;
grant select on public.staffing_standby to authenticated;
create policy standby_select on public.staffing_standby for select to authenticated using (
  freelancer_id = (select auth.uid())
  or exists (select 1 from public.staffing_requests r where r.id = request_id and r.labor_org is not null and public.is_member(r.labor_org)));


-- Expired or cancelled offers don't put a person on the show.
CREATE OR REPLACE FUNCTION public.event_role(p_event uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when public.is_member(e.planner_org) then 'planner'
    when public.is_member(e.production_org) then 'production'
    when (e.labor_org is not null and public.is_member(e.labor_org)) or public.is_event_provider(e.id) then 'labor'
    when exists (select 1 from public.offers o where o.event_id = e.id and o.freelancer_id = (select auth.uid()) and o.status not in ('declined', 'expired', 'cancelled')) then 'freelancer'
  end
  from public.events e where e.id = p_event;
$function$;

create table public.booking_spans (
  offer_id uuid primary key references public.offers(id) on delete cascade,
  freelancer_id uuid not null,
  span tstzrange not null check (not isempty(span)),
  constraint booking_spans_no_overlap exclude using gist (freelancer_id with =, span with &&)
);
alter table public.booking_spans enable row level security;          -- no policies: read only through RPCs and server code
revoke all on public.booking_spans from anon, authenticated;

-- Span of an offer as booked now (after call changes), in the venue's zone.
create or replace function public.offer_span(p_offer uuid) returns tstzrange
language sql stable security definer set search_path = '' as $$
  select public.call_span(r.work_date, coalesce(o.confirmed_call, o.call_time, r.call_time),
                          coalesce(o.confirmed_hours, o.hours, r.hours), e.time_zone, r.call_fold)
  from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = r.event_id
  where o.id = p_offer $$;
revoke execute on function public.offer_span(uuid) from public, anon, authenticated;

-- E2. Offer is effectively expired when unanswered past expires_at, whether or not the sweep has run yet.
create or replace function public.offer_expired(o public.offers) returns boolean
language sql stable set search_path = '' as $$ select o.status = 'sent' and o.expires_at is not null and o.expires_at <= now() $$;


-- E4. Keep spans in step with every change to a confirmed booking. One trigger, so no RPC can forget:
--     confirmed -> span (re)computed and checked by the exclusion constraint; anything else -> span removed.
--     A call change that would overlap another booking fails with the same message, so the coordinator resolves it.
create or replace function public.trg_offer_span() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'confirmed' then
    insert into public.booking_spans (offer_id, freelancer_id, span) values (new.id, new.freelancer_id, public.offer_span(new.id))
    on conflict (offer_id) do update set span = excluded.span, freelancer_id = excluded.freelancer_id;
  else
    delete from public.booking_spans where offer_id = new.id;
  end if;
  return null;
exception when exclusion_violation then
  raise exception using errcode = 'exclusion_violation', message = 'This change overlaps another call the crew member already booked';
end $$;
create trigger offer_span_sync after update of status, confirmed_call, confirmed_hours, call_time, hours on public.offers
  for each row execute function public.trg_offer_span();
--     Position edits (date, call, hours, call_fold) and event time-zone edits re-sync the confirmed offers they affect:
create or replace function public.trg_request_span() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_spans b set span = public.offer_span(b.offer_id)
   where b.offer_id in (select id from public.offers where request_id = new.id and status = 'confirmed');
  return null;
exception when exclusion_violation then
  raise exception using errcode = 'exclusion_violation', message = 'This change overlaps another call a booked crew member already has';
end $$;
create trigger request_span_sync after update of work_date, call_time, hours, call_fold on public.staffing_requests
  for each row execute function public.trg_request_span();
create or replace function public.trg_event_tz_span() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_spans b set span = public.offer_span(b.offer_id)
   where b.offer_id in (select o.id from public.offers o where o.event_id = new.id and o.status = 'confirmed');
  return null;
exception when exclusion_violation then
  raise exception using errcode = 'exclusion_violation', message = 'Changing the time zone makes a booked crew member''s calls overlap';
end $$;
create trigger event_tz_span_sync after update of time_zone on public.events for each row execute function public.trg_event_tz_span();


-- respond_offer: person lock first; expiry; explicit TBD agreement; overlap refusal (exclusion constraint). Signature change.
drop function public.respond_offer(uuid, boolean);
CREATE OR REPLACE FUNCTION public.respond_offer(p_offer uuid, p_accept boolean, p_tbd_agree boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.offers; r public.staffing_requests; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('booking:' || coalesce(auth.uid()::text, ''), 0));   -- serialize this person's answers
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This offer is not yours'; end if;
  if public.offer_expired(o) then raise exception 'This offer expired. Ask the company to send it again.'; end if;
  if o.status <> 'sent' then raise exception 'You already answered this offer'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  if p_accept then
    select count(*) into n from public.offers where request_id = r.id and status = 'confirmed';
    if n >= r.headcount then raise exception 'This position has already been filled'; end if;
    if coalesce(o.call_time, r.call_time) is null and not coalesce(p_tbd_agree, false) then
      raise exception 'This call has no time yet. Confirm you accept a call time to be announced.'; end if;
  end if;
  begin
    update public.offers set status = case when p_accept then 'confirmed' else 'declined' end, responded_at = now(),
      confirmed_call = case when p_accept then coalesce(call_time, r.call_time) end,
      confirmed_hours = case when p_accept then coalesce(hours, r.hours) end,
      confirmed_location = case when p_accept then location end
      , terms_accepted_at = case when p_accept then now() end,
      tbd_agreed_at = case when p_accept and coalesce(o.call_time, r.call_time) is null then now() end
    where id = p_offer;
  exception when exclusion_violation then
    raise exception 'This overlaps a call you already booked. Ask the company to change the call or withdraw one booking.';
  end;
  if p_accept and n + 1 >= r.headcount then update public.staffing_requests set status = 'filled' where id = r.id; end if;
  perform public.log_activity(o.event_id, case when p_accept then 'offer_confirmed' else 'offer_declined' end, r.position);
end $function$;
revoke execute on function public.respond_offer(uuid, boolean, boolean) from public, anon;
grant execute on function public.respond_offer(uuid, boolean, boolean) to authenticated;

-- send_offer: urgency-based expiry (never past the call), terms snapshot (no fee values), refuse overlapping sends. Signature change.
-- NOTE: the prev.* values are read before use in the original body; the span check therefore follows the prev lookup.

drop function public.send_offer(uuid, uuid, numeric);
CREATE OR REPLACE FUNCTION public.send_offer(p_request uuid, p_freelancer uuid, p_pay numeric, p_urgency text DEFAULT 'standard'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.staffing_requests; oid uuid; prev public.offers; v_pos public.av_positions; v_prod uuid; v_tz text; v_span tstzrange; v_min int; v_pol public.cancellation_policies;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can send offers'; end if;
  select production_org into v_prod from public.events where id = r.event_id;
  if r.labor_org = v_prod and not public.is_labor_coordinator(v_prod) then raise exception 'Only labor coordinators can send offers for your internal team'; end if;
  if r.status = 'draft' then raise exception 'This position has not been routed yet'; end if;
  if r.status = 'filled' then raise exception 'This position is already filled'; end if;
  if not exists (select 1 from public.labor_roster where labor_org = r.labor_org and user_id = p_freelancer) then raise exception 'That person is not on your crew list'; end if;
  if p_pay is null or p_pay <= 0 then raise exception 'Enter a pay rate'; end if;
  if p_urgency not in ('standard', 'upcoming', 'urgent', 'emergency') then raise exception 'Unknown urgency'; end if;
  select coalesce((select s.minutes from public.offer_expiry_settings s where s.labor_org = r.labor_org and s.urgency = p_urgency),
                  (select p.minutes from public.platform_offer_expiry p where p.urgency = p_urgency)) into v_min;
  select * into v_pol from public.cancellation_policies where labor_org = r.labor_org order by version desc limit 1;
  if v_pol.id is null then select * into v_pol from public.cancellation_policies where labor_org is null order by version desc limit 1; end if;
  if r.position_id is not null then
    select * into v_pos from public.av_positions where id = r.position_id;
    if v_pos.qualification_required and not public.meets_position_requirements(p_freelancer, r.position_id) then
      raise exception '% requires a verified certification before booking. Self-reported certifications do not count.', r.position;
    end if;
  end if;
  select * into prev from public.offers where request_id = p_request and status = 'unavailable' and freelancer_id <> p_freelancer order by responded_at desc nulls last limit 1;
  select time_zone into v_tz from public.events where id = r.event_id;
  v_span := public.call_span(r.work_date, coalesce(prev.call_time, r.call_time), coalesce(prev.hours, r.hours), v_tz, r.call_fold);
  if exists (select 1 from public.booking_spans b where b.freelancer_id = p_freelancer and b.span && v_span) then
    raise exception 'This person is already booked for an overlapping call'; end if;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by, call_time, hours, location, replaces, urgency, expires_at, cancellation_terms)
  values (p_request, r.event_id, p_freelancer, auth.uid(), prev.call_time, prev.hours, prev.location, prev.id, p_urgency,
    least(now() + make_interval(mins => v_min), coalesce(lower(v_span), now() + make_interval(mins => v_min))),
    jsonb_build_object('policy_id', v_pol.id, 'version', v_pol.version, 'name', v_pol.name, 'tiers', v_pol.tiers))
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid(),
      call_time = excluded.call_time, hours = excluded.hours, location = excluded.location, replaces = excluded.replaces, change_pending = false,
      urgency = excluded.urgency, expires_at = excluded.expires_at, cancellation_terms = excluded.cancellation_terms, terms_accepted_at = null
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, case when prev.id is null then 'offer_sent' else 'replacement_offer_sent' end, r.position);
  return oid;
end $function$;
revoke execute on function public.send_offer(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.send_offer(uuid, uuid, numeric, text) to authenticated;

-- change_call: refuse a time skipped by the clock change and a change that overlaps another booking (the person must still
-- confirm every change, including setting the time on a TBD booking, through respond_call_change).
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
  perform public.assert_local_time(r.work_date, p_call, (select e.time_zone from public.events e where e.id = o.event_id));
  if exists (select 1 from public.booking_spans b where b.freelancer_id = o.freelancer_id and b.offer_id <> o.id
             and b.span && public.call_span(r.work_date, p_call, p_hours, (select e.time_zone from public.events e where e.id = o.event_id), r.call_fold)) then
    raise exception 'The new call overlaps another call this person already booked'; end if;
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

-- E5. Cleanup: make expiry durable, notify, and never block. Idempotent; safe to run concurrently (skip locked).
create or replace function public.expire_offers(p_limit int default 500) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with due as (
    select id from public.offers where status = 'sent' and expires_at is not null and expires_at <= now()
    order by expires_at limit greatest(1, least(p_limit, 5000)) for update skip locked)
  update public.offers o set status = 'expired' from due where o.id = due.id;
  get diagnostics n = row_count;
  return n;      -- REVIEW: notify the sender per expired offer (notify_user) in the real migration
end $$;
revoke execute on function public.expire_offers(int) from public, anon, authenticated;   -- scheduler / service role only

-- Scheduler (NOT created here: scheduled-job creation is not authorized). pg_cron is already installed on the pilot (3 jobs);
-- after approval this would be a 4th job:
--   select cron.schedule('mavs-expire-offers', '*/5 * * * *', $$select public.expire_offers()$$);
-- Correctness never depends on it: respond_offer refuses expired offers, and reads treat them as expired (E2).


create or replace function public.cancel_booking(p_offer uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; side text; tz text;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.status <> 'confirmed' then raise exception 'Only a confirmed booking can be cancelled'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  side := case when o.freelancer_id = auth.uid() then 'crew'
               when r.labor_org is not null and public.is_member(r.labor_org)
                    and (r.labor_org <> (select production_org from public.events where id = o.event_id) or public.is_labor_coordinator(r.labor_org)) then 'company' end;
  if side is null then raise exception 'Only the crew member or their company can cancel this booking'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason'; end if;
  select time_zone into tz from public.events where id = o.event_id;
  update public.offers set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_side = side,
    cancel_reason = left(trim(p_reason), 500),
    cancel_notice_hours = round(extract(epoch from (lower(public.offer_span(o.id)) - now())) / 3600, 1)
  where id = p_offer;                                     -- offer_span_sync removes the span; no fee is computed
  update public.staffing_requests set status = 'routed' where id = r.id and status = 'filled';
  perform public.log_activity(o.event_id, 'booking_cancelled_' || side, r.position);
end $$;
revoke execute on function public.cancel_booking(uuid, text) from public, anon;
grant execute on function public.cancel_booking(uuid, text) to authenticated;

-- Backfill: one span per confirmed booking. If any two overlap, this fails and the whole migration stops for a person to
-- resolve it (pilot 2026-12-15: 5 confirmed, 0 same-day doubles).
insert into public.booking_spans (offer_id, freelancer_id, span)
select o.id, o.freelancer_id, public.offer_span(o.id) from public.offers o where o.status = 'confirmed';

-- ROLLBACK (one transaction): update offers set status = 'declined' where status in ('expired','cancelled'); restore the
-- status check; drop triggers offer_span_sync, request_span_sync, event_tz_span_sync; drop table booking_spans; restore
-- respond_offer(uuid,boolean), send_offer(uuid,uuid,numeric), change_call and event_role from their migrations; drop the
-- new functions, tables and offers columns. btree_gist may stay.
