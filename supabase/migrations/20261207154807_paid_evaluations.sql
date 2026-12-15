-- Paid hands-on evaluations (Kevin, Dec 7). Production companies opt in to evaluate techs for a position, for a fee.
-- A tech must pass that position's online quiz first. The company schedules it, evaluates, and records pass or fail.
-- A pass gives the tech an "Evaluated" badge (above the quiz's "Verified"). Until card payments are on, the tech pays the
-- company directly; the company marks the fee paid in the app.

create table public.evaluation_offers (
  org_id uuid not null references public.orgs(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  fee numeric(10,2) not null check (fee >= 0 and fee <= 5000),
  location text, note text,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (org_id, position_id)
);
alter table public.evaluation_offers enable row level security;
create policy evaluation_offers_select on public.evaluation_offers for select to authenticated using (active or public.is_member(org_id));
revoke all on public.evaluation_offers from anon, authenticated, public;
grant select on public.evaluation_offers to authenticated;

create table public.evaluation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  fee numeric(10,2) not null,
  status text not null default 'requested' check (status in ('requested','scheduled','passed','failed','declined','cancelled')),
  tech_note text, company_note text, scheduled_at timestamptz, location text,
  paid boolean not null default false, paid_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index evaluation_requests_org on public.evaluation_requests (org_id, status);
create index evaluation_requests_user on public.evaluation_requests (user_id, position_id);
create unique index evaluation_requests_one_open on public.evaluation_requests (user_id, position_id) where status in ('requested','scheduled');
alter table public.evaluation_requests enable row level security;
create policy evaluation_requests_select on public.evaluation_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(org_id) or public.is_pilot_admin());
revoke all on public.evaluation_requests from anon, authenticated, public;
grant select on public.evaluation_requests to authenticated;

-- Hands-on passes, visible to the same people who can see someone's positions (like tech_verifications).
create table public.tech_evaluations (
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid not null references public.av_positions(id) on delete cascade,
  org_id uuid references public.orgs(id) on delete set null,
  evaluated_at timestamptz not null default now(),
  primary key (user_id, position_id)
);
alter table public.tech_evaluations enable row level security;
create policy tech_evaluations_select on public.tech_evaluations for select to authenticated
  using (user_id = (select auth.uid()) or public.is_pilot_admin()
    or exists (select 1 from public.profiles p where p.id = tech_evaluations.user_id)
    or public.sees_discoverable(user_id));
revoke all on public.tech_evaluations from anon, authenticated, public;
grant select on public.tech_evaluations to authenticated;

-- Company admin: offer (or stop offering) evaluations for a quiz position.
create or replace function public.set_evaluation_offer(p_org uuid, p_position uuid, p_fee numeric, p_location text, p_note text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can set this'; end if;
  if not exists (select 1 from public.orgs where id = p_org and kind = 'production') then raise exception 'Only production companies can offer evaluations'; end if;
  if not exists (select 1 from public.quiz_questions where position_id = p_position and active) then raise exception 'That position has no skills quiz yet'; end if;
  if p_fee is null or p_fee < 0 or p_fee > 5000 then raise exception 'Enter a fee between $0 and $5,000'; end if;
  insert into public.evaluation_offers (org_id, position_id, fee, location, note, active, updated_at)
  values (p_org, p_position, round(p_fee, 2), nullif(left(trim(p_location), 200), ''), nullif(left(trim(p_note), 600), ''), coalesce(p_active, true), now())
  on conflict (org_id, position_id) do update set fee = excluded.fee, location = excluded.location, note = excluded.note, active = excluded.active, updated_at = now();
end $$;

-- Tech: ask a company to evaluate them.
create or replace function public.request_evaluation(p_org uuid, p_position uuid, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.evaluation_offers; v_id uuid; v_name text; v_pos text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into o from public.evaluation_offers where org_id = p_org and position_id = p_position and active;
  if not found then raise exception 'That company isn''t offering this evaluation right now'; end if;
  if not exists (select 1 from public.tech_verifications where user_id = auth.uid() and position_id = p_position) then
    raise exception 'Pass the online quiz for this position first'; end if;
  if exists (select 1 from public.tech_evaluations where user_id = auth.uid() and position_id = p_position) then
    raise exception 'You''re already evaluated for this position'; end if;
  if exists (select 1 from public.memberships where user_id = auth.uid() and org_id = p_org) then
    raise exception 'You can''t be evaluated by your own company'; end if;
  if exists (select 1 from public.evaluation_requests where user_id = auth.uid() and position_id = p_position and status in ('requested','scheduled')) then
    raise exception 'You already have an evaluation in progress for this position'; end if;
  insert into public.evaluation_requests (user_id, org_id, position_id, fee, tech_note)
  values (auth.uid(), p_org, p_position, o.fee, nullif(left(trim(p_note), 600), '')) returning id into v_id;
  select full_name into v_name from public.profiles where id = auth.uid();
  select acronym into v_pos from public.av_positions where id = p_position;
  insert into public.notifications (user_id, kind, title, link)
  select m.user_id, 'evaluation', left(coalesce(v_name, 'A tech') || ' asked for a ' || v_pos || ' evaluation', 240), '/evaluations'
  from public.memberships m where m.org_id = p_org and m.role = 'admin';
  return v_id;
end $$;

-- Tech: cancel before it happens.
create or replace function public.cancel_evaluation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.evaluation_requests;
begin
  select * into r from public.evaluation_requests where id = p_id for update;
  if not found or r.user_id is distinct from auth.uid() then raise exception 'Request not found'; end if;
  if r.status not in ('requested','scheduled') then raise exception 'This evaluation can''t be cancelled now'; end if;
  update public.evaluation_requests set status = 'cancelled', updated_at = now() where id = p_id;
  insert into public.notifications (user_id, kind, title, link)
  select m.user_id, 'evaluation', left((select full_name from public.profiles where id = r.user_id) || ' cancelled their evaluation', 240), '/evaluations'
  from public.memberships m where m.org_id = r.org_id and m.role = 'admin';
end $$;

-- Company admin: schedule, decline, mark paid, record the result.
create or replace function public.update_evaluation(p_id uuid, p_action text, p_when timestamptz, p_location text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.evaluation_requests; v_pos text; v_org text; v_title text;
begin
  select * into r from public.evaluation_requests where id = p_id for update;
  if not found or not public.is_org_admin(r.org_id) then raise exception 'Request not found'; end if;
  select acronym into v_pos from public.av_positions where id = r.position_id;
  select name into v_org from public.orgs where id = r.org_id;
  if p_action = 'schedule' then
    if r.status not in ('requested','scheduled') then raise exception 'This evaluation is already closed'; end if;
    if p_when is null or p_when < now() - interval '1 hour' then raise exception 'Pick a date and time that hasn''t passed'; end if;
    update public.evaluation_requests set status = 'scheduled', scheduled_at = p_when, location = nullif(left(trim(p_location), 200), ''),
      company_note = coalesce(nullif(left(trim(p_note), 600), ''), company_note), decided_by = auth.uid(), updated_at = now() where id = p_id;
    v_title := v_org || ' scheduled your ' || v_pos || ' evaluation: ' || to_char(p_when at time zone 'America/New_York', 'Dy Mon DD, HH12:MI AM') || ' ET';
  elsif p_action = 'decline' then
    if r.status <> 'requested' then raise exception 'Only new requests can be declined'; end if;
    update public.evaluation_requests set status = 'declined', company_note = nullif(left(trim(p_note), 600), ''), decided_by = auth.uid(), updated_at = now() where id = p_id;
    v_title := v_org || ' can''t do your ' || v_pos || ' evaluation';
  elsif p_action in ('paid','unpaid') then
    if r.status in ('declined','cancelled') then raise exception 'This evaluation is closed'; end if;
    update public.evaluation_requests set paid = (p_action = 'paid'), paid_at = case when p_action = 'paid' then now() end, updated_at = now() where id = p_id;
    if p_action = 'paid' then v_title := v_org || ' got your $' || to_char(r.fee, 'FM999990.00') || ' evaluation fee'; end if;
  elsif p_action in ('pass','fail') then
    if r.status <> 'scheduled' then raise exception 'Schedule the evaluation before recording a result'; end if;
    update public.evaluation_requests set status = case when p_action = 'pass' then 'passed' else 'failed' end,
      company_note = coalesce(nullif(left(trim(p_note), 600), ''), company_note), decided_by = auth.uid(), updated_at = now() where id = p_id;
    if p_action = 'pass' then
      insert into public.tech_evaluations (user_id, position_id, org_id) values (r.user_id, r.position_id, r.org_id)
      on conflict (user_id, position_id) do update set org_id = excluded.org_id, evaluated_at = now();
      v_title := 'You passed your ' || v_pos || ' evaluation with ' || v_org;
    else
      v_title := 'Your ' || v_pos || ' evaluation with ' || v_org || ' wasn''t a pass this time';
    end if;
  else
    raise exception 'Unknown action';
  end if;
  if v_title is not null then
    insert into public.notifications (user_id, kind, title, link) values (r.user_id, 'evaluation', left(v_title, 240), '/quiz/' || r.position_id || '/evaluate');
  end if;
end $$;

revoke all on function public.set_evaluation_offer(uuid, uuid, numeric, text, text, boolean), public.request_evaluation(uuid, uuid, text),
  public.cancel_evaluation(uuid), public.update_evaluation(uuid, text, timestamptz, text, text) from public, anon;
grant execute on function public.set_evaluation_offer(uuid, uuid, numeric, text, text, boolean), public.request_evaluation(uuid, uuid, text),
  public.cancel_evaluation(uuid), public.update_evaluation(uuid, text, timestamptz, text, text) to authenticated;

-- The quiz list also reports hands-on status.
drop function if exists public.quiz_overview();
create or replace function public.quiz_overview()
returns table (position_id uuid, acronym text, title text, department text, questions int,
  passed_at timestamptz, last_score int, last_total int, last_at timestamptz, next_try timestamptz,
  evaluated_at timestamptz, evaluated_by text, eval_status text, offers int)
language sql stable security definer set search_path = '' as $$
  select p.id, p.acronym, p.title, d.name, count(q.id)::int,
    v.verified_at, a.score, a.total, a.created_at,
    case when v.verified_at is null and a.passed is false and a.created_at > now() - interval '24 hours' then a.created_at + interval '24 hours' end,
    e.evaluated_at, (select o.name from public.orgs o where o.id = e.org_id),
    (select r.status from public.evaluation_requests r where r.user_id = auth.uid() and r.position_id = p.id order by r.created_at desc limit 1),
    (select count(*)::int from public.evaluation_offers eo where eo.position_id = p.id and eo.active)
  from public.av_positions p
  join public.av_departments d on d.id = p.department_id
  join public.quiz_questions q on q.position_id = p.id and q.active
  left join public.tech_verifications v on v.position_id = p.id and v.user_id = auth.uid()
  left join public.tech_evaluations e on e.position_id = p.id and e.user_id = auth.uid()
  left join lateral (select x.score, x.total, x.passed, x.created_at from public.quiz_attempts x
    where x.user_id = auth.uid() and x.position_id = p.id order by x.created_at desc limit 1) a on true
  where auth.uid() is not null
  group by p.id, p.acronym, p.title, d.name, d.display_order, p.display_order, v.verified_at, a.score, a.total, a.passed, a.created_at, e.evaluated_at, e.org_id
  order by d.display_order, p.display_order, p.acronym;
$$;
revoke all on function public.quiz_overview() from public, anon;
grant execute on function public.quiz_overview() to authenticated;

-- Tech: companies offering an evaluation for a position, and my own requests for it.
create or replace function public.evaluation_offer_list(p_position uuid)
returns table (org_id uuid, org_name text, coverage text, fee numeric, location text, note text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, o.coverage, eo.fee, eo.location, eo.note
  from public.evaluation_offers eo join public.orgs o on o.id = eo.org_id
  where eo.position_id = p_position and eo.active and auth.uid() is not null
  order by eo.fee, o.name;
$$;
create or replace function public.my_evaluations(p_position uuid)
returns table (id uuid, org_name text, fee numeric, status text, scheduled_at timestamptz, location text, company_note text, tech_note text, paid boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, o.name, r.fee, r.status, r.scheduled_at, r.location, r.company_note, r.tech_note, r.paid, r.created_at
  from public.evaluation_requests r join public.orgs o on o.id = r.org_id
  where r.user_id = auth.uid() and r.position_id = p_position order by r.created_at desc;
$$;
-- Company: requests sent to us, with the tech's contact details (they chose to ask us).
create or replace function public.org_evaluations(p_org uuid)
returns table (id uuid, user_id uuid, tech_name text, tech_email text, tech_phone text, tech_city text, acronym text, position_title text,
  fee numeric, status text, scheduled_at timestamptz, location text, company_note text, tech_note text, paid boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_org) then raise exception 'Not your company'; end if;
  return query select r.id, r.user_id, p.full_name, p.email, p.phone, p.city, ap.acronym, ap.title,
    r.fee, r.status, r.scheduled_at, r.location, r.company_note, r.tech_note, r.paid, r.created_at
  from public.evaluation_requests r join public.profiles p on p.id = r.user_id join public.av_positions ap on ap.id = r.position_id
  where r.org_id = p_org
  order by case r.status when 'requested' then 0 when 'scheduled' then 1 else 2 end, coalesce(r.scheduled_at, r.created_at);
end $$;
revoke all on function public.evaluation_offer_list(uuid), public.my_evaluations(uuid), public.org_evaluations(uuid) from public, anon;
grant execute on function public.evaluation_offer_list(uuid), public.my_evaluations(uuid), public.org_evaluations(uuid) to authenticated;
