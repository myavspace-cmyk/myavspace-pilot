
alter table public.offers drop constraint if exists offers_status_check;
alter table public.offers add constraint offers_status_check check (status in ('sent','confirmed','declined','unavailable'));

-- Effective call details per booking (null = use the position's details) and the last details the tech confirmed.
alter table public.offers add column if not exists call_time time;
alter table public.offers add column if not exists hours numeric(5,2);
alter table public.offers add column if not exists location text;
alter table public.offers add column if not exists confirmed_call time;
alter table public.offers add column if not exists confirmed_hours numeric(5,2);
alter table public.offers add column if not exists confirmed_location text;
alter table public.offers add column if not exists change_pending boolean not null default false;
alter table public.offers add column if not exists replaces uuid references public.offers on delete set null;

create table if not exists public.call_changes (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  prev_call time, prev_hours numeric(5,2), prev_location text,
  new_call time not null, new_hours numeric(5,2) not null, new_location text,
  reason text,
  changed_by uuid references auth.users,
  created_at timestamptz not null default now(),
  response text not null default 'pending' check (response in ('pending','accepted','unavailable','superseded')),
  responded_at timestamptz
);
create index if not exists call_changes_offer on public.call_changes (offer_id);
alter table public.call_changes enable row level security;
create policy call_changes_select on public.call_changes for select to authenticated using (
  exists (select 1 from public.offers o where o.id = call_changes.offer_id and o.freelancer_id = auth.uid())
  or public.event_role(event_id) in ('production','labor')
);

create table if not exists public.worked_hours (
  offer_id uuid primary key references public.offers on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  time_in time not null, time_out time not null, break_min int not null default 0 check (break_min between 0 and 600),
  hours numeric(5,2) not null,
  note text,
  status text not null default 'submitted' check (status in ('submitted','approved','correction')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users, reviewed_at timestamptz, review_note text
);
alter table public.worked_hours enable row level security;
create policy worked_hours_select on public.worked_hours for select to authenticated using (
  exists (select 1 from public.offers o where o.id = worked_hours.offer_id and o.freelancer_id = auth.uid())
  or public.event_role(event_id) in ('production','labor')
);

create table if not exists public.pilot_settings (key text primary key, value text not null);
alter table public.pilot_settings enable row level security;
create policy pilot_settings_select on public.pilot_settings for select to authenticated using (true);
insert into public.pilot_settings (key, value) values ('allow_early_hours', 'true') on conflict (key) do nothing;

-- Labor changes a confirmed booking's call. A later change supersedes an unanswered one.
create or replace function public.change_call(p_offer uuid, p_call time, p_hours numeric, p_location text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null then raise exception 'Booking not found'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  if r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the labor company can change a call'; end if;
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
end $$;

-- The tech answers a call change.
create or replace function public.respond_call_change(p_offer uuid, p_can_make boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This booking is not yours'; end if;
  if not o.change_pending then raise exception 'There is no call change waiting for you'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  if p_can_make then
    update public.offers set change_pending = false, confirmed_call = call_time, confirmed_hours = hours, confirmed_location = location where id = p_offer;
    update public.call_changes set response = 'accepted', responded_at = now() where offer_id = p_offer and response = 'pending';
    perform public.log_activity(o.event_id, 'call_change_accepted', r.position);
  else
    update public.offers set change_pending = false, status = 'unavailable', responded_at = now() where id = p_offer;
    update public.call_changes set response = 'unavailable', responded_at = now() where offer_id = p_offer and response = 'pending';
    update public.staffing_requests set status = 'routed' where id = r.id and status = 'filled';
    perform public.log_activity(o.event_id, 'crew_unavailable', r.position);
  end if;
end $$;

-- Offers: a replacement for an unavailable tech carries the revised call.
create or replace function public.send_offer(p_request uuid, p_freelancer uuid, p_pay numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; oid uuid; prev public.offers;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can send offers'; end if;
  if r.status = 'draft' then raise exception 'This position has not been routed yet'; end if;
  if r.status = 'filled' then raise exception 'This position is already filled'; end if;
  if not exists (select 1 from public.labor_roster where labor_org = r.labor_org and user_id = p_freelancer) then raise exception 'That person is not on your crew list'; end if;
  if p_pay is null or p_pay <= 0 then raise exception 'Enter a pay rate'; end if;
  select * into prev from public.offers where request_id = p_request and status = 'unavailable' and freelancer_id <> p_freelancer order by responded_at desc nulls last limit 1;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by, call_time, hours, location, replaces)
  values (p_request, r.event_id, p_freelancer, auth.uid(), prev.call_time, prev.hours, prev.location, prev.id)
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid(),
      call_time = excluded.call_time, hours = excluded.hours, location = excluded.location, replaces = excluded.replaces, change_pending = false
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, case when prev.id is null then 'offer_sent' else 'replacement_offer_sent' end, r.position);
  return oid;
end $$;

-- Confirming sets the confirmed call details.
create or replace function public.respond_offer(p_offer uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; n int := 0;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This offer is not yours'; end if;
  if o.status <> 'sent' then raise exception 'You already answered this offer'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  if p_accept then
    select count(*) into n from public.offers where request_id = r.id and status = 'confirmed';
    if n >= r.headcount then raise exception 'This position has already been filled'; end if;
  end if;
  update public.offers set status = case when p_accept then 'confirmed' else 'declined' end, responded_at = now(),
    confirmed_call = case when p_accept then coalesce(call_time, r.call_time) end,
    confirmed_hours = case when p_accept then coalesce(hours, r.hours) end,
    confirmed_location = case when p_accept then location end
  where id = p_offer;
  if p_accept and n + 1 >= r.headcount then update public.staffing_requests set status = 'filled' where id = r.id; end if;
  perform public.log_activity(o.event_id, case when p_accept then 'offer_confirmed' else 'offer_declined' end, r.position);
end $$;

-- Roster uses each booking's effective call. Planners still see confirmed crew only.
create or replace function public.event_roster(p_event uuid)
returns table (offer_id uuid, "position" text, work_date date, call_time time, hours numeric, crew_name text, status text, responded_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_role text := public.event_role(p_event);
begin
  if v_role is null then raise exception 'Not found'; end if;
  return query
    select o.id, s.position, s.work_date, coalesce(o.call_time, s.call_time), coalesce(o.hours, s.hours), p.full_name,
      case when o.change_pending and o.status = 'confirmed' then 'change pending' else o.status end, o.responded_at
    from public.offers o join public.staffing_requests s on s.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    where o.event_id = p_event and (o.status = 'confirmed' or (v_role in ('production','labor') and o.status <> 'declined'))
    order by s.work_date, coalesce(o.call_time, s.call_time), s.position;
end $$;

-- Worked hours: the tech submits on or after show day (the pilot allows early entry for testing).
create or replace function public.submit_hours(p_offer uuid, p_in time, p_out time, p_break int, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; mins int; early boolean;
begin
  select * into o from public.offers where id = p_offer;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This booking is not yours'; end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed bookings take worked hours'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  select value = 'true' into early from public.pilot_settings where key = 'allow_early_hours';
  if r.work_date > current_date and not coalesce(early, false) then raise exception 'You can enter hours on or after show day'; end if;
  if p_in is null or p_out is null then raise exception 'Enter time in and time out'; end if;
  mins := extract(epoch from (p_out - p_in))::int / 60;
  if mins < 0 then mins := mins + 1440; end if;
  mins := mins - coalesce(p_break, 0);
  if mins <= 0 then raise exception 'Worked time must be more than the break'; end if;
  if exists (select 1 from public.worked_hours where offer_id = p_offer and status = 'approved') then raise exception 'These hours are already approved'; end if;
  insert into public.worked_hours (offer_id, event_id, time_in, time_out, break_min, hours, note)
  values (p_offer, o.event_id, p_in, p_out, coalesce(p_break, 0), round(mins / 60.0, 2), nullif(trim(p_note), ''))
  on conflict (offer_id) do update set time_in = excluded.time_in, time_out = excluded.time_out, break_min = excluded.break_min,
    hours = excluded.hours, note = excluded.note, status = 'submitted', submitted_at = now(), reviewed_by = null, reviewed_at = null;
  perform public.log_activity(o.event_id, 'hours_submitted', r.position);
end $$;

create or replace function public.review_hours(p_offer uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests;
begin
  select s.* into r from public.offers o join public.staffing_requests s on s.id = o.request_id where o.id = p_offer;
  if r.id is null or not public.is_member(r.labor_org) then raise exception 'Only the labor company can review hours'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Say what needs correcting'; end if;
  update public.worked_hours set status = case when p_approve then 'approved' else 'correction' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
  where offer_id = p_offer and status = 'submitted';
  if not found then raise exception 'There are no submitted hours to review'; end if;
  perform public.log_activity(r.event_id, case when p_approve then 'hours_approved' else 'hours_correction' end, r.position);
end $$;

revoke execute on function public.change_call(uuid, time, numeric, text, text), public.respond_call_change(uuid, boolean),
  public.submit_hours(uuid, time, time, int, text), public.review_hours(uuid, boolean, text) from public, anon;
grant execute on function public.change_call(uuid, time, numeric, text, text), public.respond_call_change(uuid, boolean),
  public.submit_hours(uuid, time, time, int, text), public.review_hours(uuid, boolean, text) to authenticated;

-- Existing confirmed bookings: record what was confirmed.
update public.offers o set confirmed_call = coalesce(o.call_time, s.call_time), confirmed_hours = coalesce(o.hours, s.hours)
from public.staffing_requests s where s.id = o.request_id and o.status = 'confirmed' and o.confirmed_call is null;
