-- DRAFT ONLY: NOT A MIGRATION. Do not move into supabase/migrations or apply without independent DB security and
-- concurrency review and owner approval. Proposal: docs/plans/booking-protection-proposal.md
-- Product design approved 2026-12-15 (#12 7720697234). Cancellation fee percentages are NOT approved: none are seeded.
begin;

-- Venue time zone (IANA). Calls are local wall-clock times at the venue.
alter table public.events add column time_zone text not null default 'America/Chicago'
  check (time_zone in (select name from pg_timezone_names));  -- (enforced in a trigger in the real migration: CHECK can't subquery)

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

-- Offer expiry: platform defaults + per-company overrides (bounded).
create table public.platform_offer_expiry (id int primary key default 1 check (id = 1),
  standard interval not null default '48 hours', upcoming interval not null default '24 hours',
  urgent interval not null default '4 hours', emergency interval not null default '30 minutes',
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now());
insert into public.platform_offer_expiry (id) values (1);
create table public.offer_expiry_settings (labor_org uuid primary key references public.orgs(id) on delete cascade,
  standard interval, upcoming interval, urgent interval, emergency interval,
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now(),
  check (coalesce(standard, '15 min') between '15 min' and '7 days' and coalesce(upcoming, '15 min') between '15 min' and '7 days'
     and coalesce(urgent, '15 min') between '15 min' and '7 days' and coalesce(emergency, '15 min') between '15 min' and '7 days'));

-- Cancellation policies: versioned, immutable; platform default + company versions. Tier pay values left pending.
create table public.cancellation_policies (id uuid primary key default gen_random_uuid(),
  labor_org uuid references public.orgs(id) on delete cascade,            -- null = platform default
  version int not null, name text not null, wording text not null,
  tiers jsonb not null check (jsonb_typeof(tiers) = 'array'),             -- [{"notice_hours": 48, "pay": "pending-approval"}, ...]
  effective_at timestamptz not null default now(), created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  unique (labor_org, version));
create table public.labor_cancellation_choice (labor_org uuid primary key references public.orgs(id) on delete cascade,
  policy_id uuid not null references public.cancellation_policies(id), chosen_by uuid references auth.users(id), chosen_at timestamptz not null default now());

alter table public.offers
  add column kind text not null default 'offer' check (kind in ('offer','availability_check')),
  add column urgency text check (urgency in ('standard','upcoming','urgent','emergency')),
  add column expires_at timestamptz,
  add column cancellation_terms jsonb,            -- snapshot disclosed at send (policy id, version, tiers, wording)
  add column terms_accepted_at timestamptz,       -- set when the freelancer accepts those exact terms
  add column cancelled_at timestamptz, add column cancelled_by uuid references auth.users(id),
  add column cancel_side text check (cancel_side in ('company','freelancer')), add column cancel_reason text,
  add column cancel_notice_hours numeric;
-- (status check gains 'expired','cancelled','available','not_available' in the real migration)

create table public.staffing_standby (request_id uuid not null references public.staffing_requests(id) on delete cascade,
  freelancer_id uuid not null references auth.users(id) on delete cascade, rank int not null check (rank between 1 and 20),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  primary key (request_id, freelancer_id), unique (request_id, rank));

-- RLS: read via policies (company members / the person themselves); no write grants; writes via RPCs only.
alter table public.offer_expiry_settings enable row level security;
alter table public.cancellation_policies enable row level security;
alter table public.labor_cancellation_choice enable row level security;
alter table public.staffing_standby enable row level security;
alter table public.platform_offer_expiry enable row level security;
revoke all on public.offer_expiry_settings, public.cancellation_policies, public.labor_cancellation_choice, public.staffing_standby, public.platform_offer_expiry from anon, authenticated;
grant select on public.offer_expiry_settings, public.cancellation_policies, public.labor_cancellation_choice, public.staffing_standby, public.platform_offer_expiry to authenticated;
create policy expiry_read on public.offer_expiry_settings for select using (public.is_member(labor_org));
create policy platform_expiry_read on public.platform_offer_expiry for select using (true);
create policy policies_read on public.cancellation_policies for select using (labor_org is null or public.is_member(labor_org)
  or exists (select 1 from public.labor_roster lr where lr.labor_org = cancellation_policies.labor_org and lr.user_id = (select auth.uid())));
create policy choice_read on public.labor_cancellation_choice for select using (public.is_member(labor_org));
create policy standby_read on public.staffing_standby for select using (freelancer_id = (select auth.uid())
  or exists (select 1 from public.staffing_requests r where r.id = request_id and r.labor_org is not null and public.is_member(r.labor_org)));

-- Core of the accept check (shape for review; the real respond_offer keeps all its existing checks):
--   perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));          -- serialize this person's accepts
--   select * into o from public.offers where id = p_offer for update;              -- then the offer
--   if o.expires_at is not null and o.expires_at <= now() then raise exception 'This offer expired; ask the company to resend'; end if;
--   select r.*, e.time_zone into r, tz from public.staffing_requests r join public.events e on e.id = r.event_id where r.id = o.request_id for update;
--   if p_accept and exists (
--        select 1 from public.offers o2 join public.staffing_requests r2 on r2.id = o2.request_id join public.events e2 on e2.id = r2.event_id
--        where o2.freelancer_id = o.freelancer_id and o2.status = 'confirmed' and o2.id <> o.id
--          and public.call_span(r2.work_date, coalesce(o2.confirmed_call, o2.call_time, r2.call_time), coalesce(o2.confirmed_hours, o2.hours, r2.hours), e2.time_zone, r2.call_fold)
--           && public.call_span(r.work_date, coalesce(o.call_time, r.call_time), coalesce(o.hours, r.hours), tz, r.call_fold))
--   then perform public.log_activity(o.event_id, 'conflict_blocked', r.position);
--        raise exception 'This overlaps a call you already booked. The company has been told and can resolve it.'; end if;
--   ... existing accept logic ...; update public.offers set terms_accepted_at = now() where id = p_offer;   -- accepted terms preserved
commit;

-- ROLLBACK (draft): drop the new tables; drop the new offers/events columns; drop function public.call_span(date, time, numeric, text, text), public.assert_local_time(date, time, text), public.local_instants(date, time, text); drop column staffing_requests.call_fold;
--   restore the previous offers status check.
