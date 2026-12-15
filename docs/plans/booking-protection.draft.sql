-- DRAFT ONLY: NOT A MIGRATION. Do not move into supabase/migrations or apply without independent DB security and
-- concurrency review and owner approval. Proposal: docs/plans/booking-protection-proposal.md
begin;
alter table public.offers
  add column kind text not null default 'offer' check (kind in ('offer','availability_check')),
  add column expires_at timestamptz,
  add column cancellation_terms jsonb,
  add column cancelled_at timestamptz, add column cancelled_by uuid references auth.users(id), add column cancel_reason text,
  add column conflict_override text;
alter table public.offers drop constraint if exists offers_status_check;
alter table public.offers add constraint offers_status_check check (status in ('sent','confirmed','declined','unavailable','expired','cancelled','available','not_available'));

create table public.staffing_standby (
  request_id uuid not null references public.staffing_requests(id) on delete cascade,
  freelancer_id uuid not null references auth.users(id) on delete cascade,
  rank int not null check (rank between 1 and 20),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  primary key (request_id, freelancer_id), unique (request_id, rank));
alter table public.staffing_standby enable row level security;
revoke all on public.staffing_standby from anon, authenticated;
grant select on public.staffing_standby to authenticated;
create policy standby_select on public.staffing_standby for select using (
  freelancer_id = (select auth.uid())
  or exists (select 1 from public.staffing_requests r where r.id = request_id and r.labor_org is not null and public.is_member(r.labor_org)));

create table public.cancellation_terms (
  labor_org uuid primary key references public.orgs(id) on delete cascade,
  tiers jsonb not null check (jsonb_typeof(tiers) = 'array'),      -- [{"hours_before": 48, "pay_pct": 50}, {"hours_before": 24, "pay_pct": 100}]
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now());
alter table public.cancellation_terms enable row level security;
revoke all on public.cancellation_terms from anon, authenticated;
grant select on public.cancellation_terms to authenticated;
create policy terms_select on public.cancellation_terms for select using (
  public.is_member(labor_org) or exists (select 1 from public.labor_roster lr where lr.labor_org = cancellation_terms.labor_org and lr.user_id = (select auth.uid())));

-- Overlap rule shared by the app and the server (minutes on a continuous clock; unknown time = whole day).
create or replace function public.call_span(p_date date, p_call time, p_hours numeric) returns tstzrange
language sql immutable set search_path = '' as $$
  select case when p_call is null then tstzrange(p_date::timestamptz, (p_date + 1)::timestamptz, '[)')
    else tstzrange((p_date + p_call)::timestamptz, (p_date + p_call)::timestamptz + make_interval(mins => round(coalesce(p_hours, 0) * 60)::int), '[)') end $$;

-- respond_offer (accept) gains, inside its existing row lock:
--   if exists (select 1 from public.offers o2 join public.staffing_requests r2 on r2.id = o2.request_id
--              where o2.freelancer_id = auth.uid() and o2.status = 'confirmed' and o2.id <> p_offer
--                and public.call_span(r2.work_date, coalesce(o2.confirmed_call, o2.call_time, r2.call_time), coalesce(o2.confirmed_hours, o2.hours, r2.hours))
--                 && public.call_span(<this offer>))
--      and coalesce(trim(p_override), '') = '' then raise exception 'This overlaps a call you already booked'; end if;
--   if o.expires_at is not null and o.expires_at < now() then raise exception 'This offer expired; ask the company to resend'; end if;
commit;
-- ROLLBACK (draft): drop function public.call_span(date, time, numeric); drop table public.cancellation_terms; drop table public.staffing_standby;
-- alter table public.offers drop constraint offers_status_check; (restore the previous check) ; alter table public.offers drop column kind, drop column expires_at,
-- drop column cancellation_terms, drop column cancelled_at, drop column cancelled_by, drop column cancel_reason, drop column conflict_override;
