-- DRAFT ONLY: NOT A MIGRATION. Booking enforcement for engineering review (proposal: booking-protection-proposal.md,
-- "Enforcement for engineering review"). Depends on booking-protection.draft.sql (time_zone, call_span, call_fold,
-- offers.expires_at). Verified against stub tables in a throwaway local Postgres 16 (concurrent sessions), never the
-- project database. Cancellation fees stay disabled: nothing here computes or charges a fee.

-- E1. Hard guarantee against overlapping confirmed bookings: one row per confirmed booking with its absolute span, and an
--     exclusion constraint per person. Even a code path that forgets the lock can't create an overlap.
create extension if not exists btree_gist;          -- REVIEW: extension enablement needs approval (free, Supabase-supported)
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

-- E3. respond_offer: lock order is fixed (person advisory lock -> offer row -> position row) everywhere it's taken.
create or replace function public.respond_offer(p_offer uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('booking:' || auth.uid()::text, 0));     -- serialize this person
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This offer is not yours'; end if;
  if public.offer_expired(o) then raise exception 'This offer expired. Ask the company to send it again.'; end if;
  if o.status <> 'sent' then raise exception 'You already answered this offer'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  if p_accept then
    select count(*) into n from public.offers where request_id = r.id and status = 'confirmed';
    if n >= r.headcount then raise exception 'This position has already been filled'; end if;
  end if;
  begin
    update public.offers set status = case when p_accept then 'confirmed' else 'declined' end, responded_at = now(),
      confirmed_call = case when p_accept then coalesce(call_time, r.call_time) end,
      confirmed_hours = case when p_accept then coalesce(hours, r.hours) end,
      confirmed_location = case when p_accept then location end,
      terms_accepted_at = case when p_accept then now() end
    where id = p_offer;                                -- offer_span_sync (E4) writes the span; the constraint decides
  exception when exclusion_violation then
    -- Nothing is written (the whole call rolls back), so no log line survives; the company sees the conflict where it
    -- sends offers (send_offer refuses overlapping sends) and the person keeps the offer to discuss.
    raise exception 'This overlaps a call you already booked. Ask the company to change the call or withdraw one booking.';
  end;
  if p_accept and n + 1 >= r.headcount then update public.staffing_requests set status = 'filled' where id = r.id; end if;
  perform public.log_activity(o.event_id, case when p_accept then 'offer_confirmed' else 'offer_declined' end, r.position);
end $$;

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

-- Recommended scheduler: pg_cron every 5 minutes (Supabase extension, no added cost; enabling it needs approval):
--   select cron.schedule('expire-offers', '*/5 * * * *', $$select public.expire_offers()$$);
-- Correctness never depends on it: respond_offer refuses expired offers, and reads treat them as expired (E2).

-- E6. Backfill (pilot today: 5 confirmed offers, 0 same-day doubles): insert spans for confirmed offers. If any pair
--     overlaps, the insert fails and the migration stops: listed for a person to resolve, never silently dropped.
--   insert into public.booking_spans select o.id, o.freelancer_id, public.offer_span(o.id) from public.offers o where o.status = 'confirmed';

-- ROLLBACK: drop triggers offer_span_sync, request_span_sync, event_tz_span_sync; drop table booking_spans; drop functions
-- offer_span, offer_expired, expire_offers, trg_*_span; restore respond_offer from 20261201013149. btree_gist may stay.

-- Executable versions verified on the full schema: docs/plans/migration-drafts/1-time-foundation.sql and 2-booking.sql in PR #46.
