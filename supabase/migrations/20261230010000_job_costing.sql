-- Job costing, phase 1 (Issue #12 plan, owner decisions of 2026-12-28): profit per show for production companies.
-- The show is the job: every number hangs off public.events. Revenue = approved quote revisions + approved billable
-- add-ons. Actual cost = approved crew hours x the company's own pay rates (with the company's overtime rule)
-- + outside labor invoices + sub-rentals + other cost lines. Crew log show-site add-ons from their phones (offline
-- queued, idempotent keys); the office approves and sets the price; approved add-ons go onto the invoice draft.
--
-- Owner decisions: overtime rule set per company; approvers set per company (admins, or admins plus listed members);
-- the office sets add-on prices; crew actions queue offline and send later.
-- Ships unused: the app only calls these functions when MAVS_FEATURES includes job_costing.
-- Every table: RLS on, no direct access for anon/authenticated; all access through the functions below.

-- ---------- tables ----------
create table public.job_settings (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  ot1_after numeric(4,2) default 10 check (ot1_after is null or ot1_after between 1 and 24),
  ot1_mult numeric(3,2) not null default 1.5 check (ot1_mult between 1 and 3),
  ot2_after numeric(4,2) check (ot2_after is null or ot2_after between 1 and 24),
  ot2_mult numeric(3,2) check (ot2_mult is null or ot2_mult between 1 and 4),
  approver_mode text not null default 'admins' check (approver_mode in ('admins', 'admins_and_listed')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (ot2_after is null or (ot1_after is not null and ot2_after > ot1_after and ot2_mult is not null and ot2_mult >= ot1_mult)));

create table public.job_approvers (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null, added_at timestamptz not null default now(),
  removed_by uuid references auth.users(id) on delete set null, removed_at timestamptz,
  primary key (org_id, user_id));

create table public.cost_rates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  position text not null check (length(trim(position)) between 1 and 120),
  hourly_rate numeric(10,2) check (hourly_rate is null or hourly_rate >= 0),
  day_rate numeric(10,2) check (day_rate is null or day_rate >= 0),
  min_hours numeric(4,2) check (min_hours is null or min_hours between 0 and 24),
  updated_by uuid references auth.users(id) on delete set null, updated_at timestamptz not null default now(),
  removed_at timestamptz,
  check (hourly_rate is not null or day_rate is not null));
create unique index cost_rates_one_active on public.cost_rates (org_id, lower(trim(position))) where removed_at is null;

create table public.job_cost_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  category text not null check (category in ('labor', 'gear', 'subrental', 'transport', 'other')),
  kind text not null check (kind in ('budget', 'actual')),
  description text not null check (length(trim(description)) between 1 and 200),
  qty numeric(10,2) not null default 1 check (qty > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  removed_at timestamptz);
create index job_cost_lines_event on public.job_cost_lines (event_id) where removed_at is null;

create table public.job_subrentals (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  vendor text not null check (length(trim(vendor)) between 1 and 120),
  items text not null check (length(trim(items)) between 1 and 500),
  cost numeric(12,2) not null check (cost >= 0),
  po_number text check (po_number is null or length(po_number) <= 60),
  out_date date, return_date date,
  status text not null default 'hold' check (status in ('hold', 'confirmed', 'out', 'returned', 'cancelled')),
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (return_date is null or out_date is null or return_date >= out_date));
create index job_subrentals_event on public.job_subrentals (event_id);

create table public.job_addons (
  id uuid primary key default gen_random_uuid(),
  client_key uuid not null unique, -- offline queue key: a retried send never makes a second add-on
  event_id uuid not null references public.events(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  qty numeric(10,2) not null default 1 check (qty > 0),
  note text check (note is null or length(note) <= 1000),
  photo_path text check (photo_path is null or length(photo_path) <= 300),
  requested_by uuid references auth.users(id) on delete set null,
  logged_at timestamptz not null default now(),    -- when the crew member tapped it (phone time, checked on arrival)
  received_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'declined', 'billed')),
  unit_price numeric(12,2) check (unit_price is null or unit_price >= 0), -- set by the office on approval
  decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz,
  decline_reason text check (decline_reason is null or length(decline_reason) <= 400),
  invoice_id uuid references public.invoices(id) on delete set null,
  check (status not in ('approved', 'billed') or unit_price is not null));
create index job_addons_event on public.job_addons (event_id);

create table public.job_offline_keys ( -- idempotency for queued attendance taps
  client_key uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  done_at timestamptz not null default now());

create table public.job_cost_audit (
  id bigint generated always as identity primary key,
  org_id uuid, event_id uuid, actor uuid,
  entity text not null, entity_id text, action text not null,
  old jsonb, new jsonb,
  at timestamptz not null default now());
create index job_cost_audit_event on public.job_cost_audit (event_id, at desc);
create trigger job_cost_audit_no_update before update or delete on public.job_cost_audit for each row execute function public.admin_audit_immutable();
create trigger job_cost_audit_no_truncate before truncate on public.job_cost_audit for each statement execute function public.admin_audit_immutable();

do $$ declare t text; begin
  foreach t in array array['job_settings','job_approvers','cost_rates','job_cost_lines','job_subrentals','job_addons','job_offline_keys','job_cost_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.job_cost_audit_id_seq from anon, authenticated;

-- Every change to rates, settings, approvers, cost lines, sub-rentals and add-on decisions is written to the audit log.
create or replace function public.trg_job_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  insert into public.job_cost_audit (org_id, event_id, actor, entity, entity_id, action, old, new)
  values (coalesce(n->>'org_id', o->>'org_id')::uuid, coalesce(n->>'event_id', o->>'event_id')::uuid, auth.uid(), tg_table_name,
    coalesce(n->>'id', o->>'id', n->>'org_id', o->>'org_id'), lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['job_settings','job_approvers','cost_rates','job_cost_lines','job_subrentals','job_addons'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.trg_job_audit()', t || '_audit', t);
  end loop;
end $$;

-- ---------- rules ----------
-- Approvers: the company's admins, plus listed members when the company chose "admins and listed".
create or replace function public.job_is_approver(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.orgs o where o.id = p_org and o.kind::text = 'production')
    and (public.is_org_admin(p_org) or (public.is_member(p_org)
      and coalesce((select approver_mode from public.job_settings where org_id = p_org), 'admins') = 'admins_and_listed'
      and exists (select 1 from public.job_approvers a where a.org_id = p_org and a.user_id = auth.uid() and a.removed_at is null)))
$$;

-- Pay for one worked shift under a company's overtime rule (mirrored in src/lib/job-costing.ts and unit-tested there).
-- A day rate covers up to the first overtime threshold; overtime on a day rate is paid at day_rate / threshold per hour.
create or replace function public.job_pay(p_hours numeric, p_hourly numeric, p_day numeric, p_min numeric,
  p_ot1 numeric, p_m1 numeric, p_ot2 numeric, p_m2 numeric, out pay numeric, out ot_hours numeric)
language plpgsql immutable set search_path = '' as $$
declare h numeric := greatest(coalesce(p_hours, 0), coalesce(p_min, 0)); base numeric; o1 numeric := 0; o2 numeric := 0;
begin
  if p_hourly is null and p_day is null then pay := null; ot_hours := null; return; end if;
  if p_ot1 is not null and h > p_ot1 then
    o1 := (case when p_ot2 is not null then least(h, p_ot2) else h end) - p_ot1;
    if p_ot2 is not null and h > p_ot2 then o2 := h - p_ot2; end if;
  end if;
  if p_hourly is not null then
    pay := (h - o1 - o2) * p_hourly + o1 * p_hourly * coalesce(p_m1, 1) + o2 * p_hourly * coalesce(p_m2, p_m1, 1);
  else
    base := p_day / coalesce(p_ot1, greatest(h, 1));
    pay := p_day + o1 * base * coalesce(p_m1, 1) + o2 * base * coalesce(p_m2, p_m1, 1);
  end if;
  pay := round(pay, 2); ot_hours := o1 + o2;
end $$;

-- One show's numbers for its production company. Called only after the caller is checked as that company's approver.
create or replace function public.job_numbers(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.events; s public.job_settings; out jsonb; today date := public.pilot_today();
begin
  select * into e from public.events where id = p_event;
  select * into s from public.job_settings where org_id = e.production_org;
  if s.org_id is null then s.ot1_after := 10; s.ot1_mult := 1.5; end if;
  with
  quote_rev as (
    select coalesce(sum(r.subtotal), 0) amt from public.quotes q join public.quote_revisions r on r.quote_id = q.id and r.rev = q.approved_rev
    where q.event_id = p_event and q.status = 'approved'),
  addons as (select
    coalesce(sum(qty * unit_price) filter (where status in ('approved', 'billed')), 0) amt,
    count(*) filter (where status = 'submitted') waiting, count(*) filter (where status = 'approved') unbilled
    from public.job_addons where event_id = p_event),
  crew as (
    select o.id offer_id, p.full_name, r.position, r.work_date, w.hours, w.status hstatus, o.confirmed_hours,
      cr.hourly_rate, cr.day_rate, cr.min_hours,
      (public.job_pay(w.hours, cr.hourly_rate, cr.day_rate, cr.min_hours, s.ot1_after, s.ot1_mult, s.ot2_after, s.ot2_mult)) jp,
      (public.job_pay(coalesce(o.confirmed_hours, r.hours), cr.hourly_rate, cr.day_rate, cr.min_hours, s.ot1_after, s.ot1_mult, s.ot2_after, s.ot2_mult)) plan
    from public.offers o
    join public.staffing_requests r on r.id = o.request_id
    left join public.worked_hours w on w.offer_id = o.id
    left join public.profiles p on p.id = o.freelancer_id
    left join lateral (select * from public.cost_rates c where c.org_id = e.production_org and c.removed_at is null
      and lower(trim(c.position)) = lower(trim(r.position)) limit 1) cr on true
    where o.event_id = p_event and o.status = 'confirmed' and r.labor_org = e.production_org),
  labor as (select
    coalesce(sum((jp).pay) filter (where hstatus = 'approved'), 0) actual,
    coalesce(sum((plan).pay), 0) planned,
    coalesce(sum((jp).ot_hours) filter (where hstatus in ('approved', 'submitted')), 0) ot_hours,
    count(*) filter (where hstatus = 'submitted') hours_waiting,
    count(*) filter (where hourly_rate is null and day_rate is null) missing_rates
    from crew),
  outside as (select coalesce(sum(total), 0) amt, count(*) n from public.labor_invoices
    where event_id = p_event and production_org = e.production_org and status <> 'void'),
  outside_shares as (select count(*) n from public.staffing_requests where event_id = p_event and labor_org is not null
    and labor_org <> e.production_org and status in ('routed', 'filled')),
  subs as (select coalesce(sum(cost) filter (where status <> 'cancelled'), 0) amt,
    count(*) filter (where status in ('confirmed', 'out') and return_date < today) overdue
    from public.job_subrentals where event_id = p_event),
  lines as (select coalesce(sum(qty * unit_cost) filter (where kind = 'actual'), 0) actual,
    coalesce(sum(qty * unit_cost) filter (where kind = 'budget'), 0) budget
    from public.job_cost_lines where event_id = p_event and removed_at is null)
  select jsonb_build_object(
    'event_id', e.id, 'name', e.name, 'venue', e.venue, 'start_date', e.start_date, 'end_date', e.end_date, 'status', e.status,
    'revenue', round((select amt from quote_rev) + (select amt from addons), 2),
    'quote', (select amt from quote_rev), 'addons_revenue', (select amt from addons),
    'labor_actual', (select actual from labor), 'labor_planned', (select planned from labor),
    'outside_labor', (select amt from outside), 'subrentals', (select amt from subs),
    'other_actual', (select actual from lines), 'budget_lines', (select budget from lines),
    'cost', round((select actual from labor) + (select amt from outside) + (select amt from subs) + (select actual from lines), 2),
    'flags', jsonb_build_object(
      'ot_hours', (select ot_hours from labor), 'hours_waiting', (select hours_waiting from labor),
      'missing_rates', (select missing_rates from labor), 'addons_waiting', (select waiting from addons),
      'addons_unbilled', (select unbilled from addons), 'subrentals_overdue', (select overdue from subs),
      'provider_not_invoiced', (select n from outside_shares) > 0 and (select n from outside) = 0 and e.end_date < today,
      'no_approved_quote', (select amt from quote_rev) = 0))
  into out;
  out := out || jsonb_build_object('profit', round((out->>'revenue')::numeric - (out->>'cost')::numeric, 2),
    'margin', case when (out->>'revenue')::numeric > 0 then round(((out->>'revenue')::numeric - (out->>'cost')::numeric) / (out->>'revenue')::numeric * 100, 1) end);
  return out;
end $$;

-- ---------- office (approvers of the production company) ----------
create or replace function public.job_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can see costs'; end if;
  return coalesce((select jsonb_agg(public.job_numbers(e.id) order by e.start_date desc)
    from public.events e where e.production_org = p_org and e.start_date >= public.pilot_today() - 180), '[]'::jsonb);
end $$;

create or replace function public.job_show(p_org uuid, p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.events; s public.job_settings;
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can see costs'; end if;
  select * into e from public.events where id = p_event and production_org = p_org;
  if e.id is null then raise exception 'Show not found for this company'; end if;
  select * into s from public.job_settings where org_id = p_org;
  if s.org_id is null then s.ot1_after := 10; s.ot1_mult := 1.5; end if;
  return public.job_numbers(p_event) || jsonb_build_object(
    'crew', coalesce((select jsonb_agg(jsonb_build_object('offer_id', o.id, 'name', p.full_name, 'position', r.position, 'work_date', r.work_date,
        'hours', w.hours, 'hours_status', w.status, 'planned_hours', coalesce(o.confirmed_hours, r.hours),
        'rate', case when cr.id is null then null else jsonb_build_object('hourly', cr.hourly_rate, 'day', cr.day_rate, 'min', cr.min_hours) end,
        'pay', (public.job_pay(w.hours, cr.hourly_rate, cr.day_rate, cr.min_hours, s.ot1_after, s.ot1_mult, s.ot2_after, s.ot2_mult)).pay,
        'ot_hours', (public.job_pay(w.hours, cr.hourly_rate, cr.day_rate, cr.min_hours, s.ot1_after, s.ot1_mult, s.ot2_after, s.ot2_mult)).ot_hours)
        order by r.work_date, r.position, p.full_name)
      from public.offers o join public.staffing_requests r on r.id = o.request_id
      left join public.worked_hours w on w.offer_id = o.id left join public.profiles p on p.id = o.freelancer_id
      left join lateral (select * from public.cost_rates c where c.org_id = p_org and c.removed_at is null
        and lower(trim(c.position)) = lower(trim(r.position)) limit 1) cr on true
      where o.event_id = p_event and o.status = 'confirmed' and r.labor_org = p_org), '[]'::jsonb),
    'outside_invoices', coalesce((select jsonb_agg(jsonb_build_object('number', i.number, 'company', g.name, 'total', i.total, 'status', i.status) order by i.created_at)
      from public.labor_invoices i join public.orgs g on g.id = i.labor_org where i.event_id = p_event and i.production_org = p_org), '[]'::jsonb),
    'subrental_items', coalesce((select jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.created_at) from public.job_subrentals x where x.event_id = p_event), '[]'::jsonb),
    'cost_items', coalesce((select jsonb_agg(to_jsonb(x) - 'org_id' - 'created_by' order by x.created_at) from public.job_cost_lines x where x.event_id = p_event and x.removed_at is null), '[]'::jsonb),
    'addon_items', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'qty', a.qty, 'note', a.note, 'has_photo', a.photo_path is not null,
        'photo_path', a.photo_path, 'by', p.full_name, 'logged_at', a.logged_at, 'status', a.status, 'unit_price', a.unit_price,
        'decline_reason', a.decline_reason) order by a.logged_at)
      from public.job_addons a left join public.profiles p on p.id = a.requested_by where a.event_id = p_event), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'who', p.full_name, 'entity', l.entity, 'action', l.action) order by l.at desc)
      from (select * from public.job_cost_audit where event_id = p_event order by at desc limit 30) l left join public.profiles p on p.id = l.actor), '[]'::jsonb));
end $$;

create or replace function public.job_settings_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.job_settings;
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can see settings'; end if;
  select * into s from public.job_settings where org_id = p_org;
  return jsonb_build_object(
    'ot1_after', case when s.org_id is null then 10 else s.ot1_after end, 'ot1_mult', coalesce(s.ot1_mult, 1.5),
    'ot2_after', s.ot2_after, 'ot2_mult', s.ot2_mult, 'approver_mode', coalesce(s.approver_mode, 'admins'),
    'is_admin', public.is_org_admin(p_org),
    'approvers', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', p.full_name) order by p.full_name)
      from public.job_approvers a join public.profiles p on p.id = a.user_id where a.org_id = p_org and a.removed_at is null), '[]'::jsonb),
    'members', case when public.is_org_admin(p_org) then coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', p.full_name, 'role', m.role) order by p.full_name)
      from public.memberships m join public.profiles p on p.id = m.user_id where m.org_id = p_org), '[]'::jsonb) else '[]'::jsonb end,
    'rates', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position, 'hourly', c.hourly_rate, 'day', c.day_rate, 'min', c.min_hours) order by c.position)
      from public.cost_rates c where c.org_id = p_org and c.removed_at is null), '[]'::jsonb));
end $$;

-- Overtime rule and who approves: company admins only (owner decision: each company decides).
create or replace function public.job_settings_save(p_org uuid, p_ot1_after numeric, p_ot1_mult numeric, p_ot2_after numeric, p_ot2_mult numeric, p_mode text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) or not exists (select 1 from public.orgs where id = p_org and kind::text = 'production') then
    raise exception 'Only a company admin can change job-costing settings'; end if;
  insert into public.job_settings as s (org_id, ot1_after, ot1_mult, ot2_after, ot2_mult, approver_mode, updated_by, updated_at)
  values (p_org, p_ot1_after, coalesce(p_ot1_mult, 1.5), p_ot2_after, p_ot2_mult, coalesce(p_mode, 'admins'), auth.uid(), now())
  on conflict (org_id) do update set ot1_after = excluded.ot1_after, ot1_mult = excluded.ot1_mult, ot2_after = excluded.ot2_after,
    ot2_mult = excluded.ot2_mult, approver_mode = excluded.approver_mode, updated_by = auth.uid(), updated_at = now();
end $$;

create or replace function public.job_approver_set(p_org uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can choose approvers'; end if;
  if p_on and not exists (select 1 from public.memberships where org_id = p_org and user_id = p_user) then
    raise exception 'Approvers must be members of this company'; end if;
  if p_on then
    insert into public.job_approvers (org_id, user_id, added_by) values (p_org, p_user, auth.uid())
    on conflict (org_id, user_id) do update set added_by = auth.uid(), added_at = now(), removed_by = null, removed_at = null;
  else
    update public.job_approvers set removed_by = auth.uid(), removed_at = now() where org_id = p_org and user_id = p_user and removed_at is null;
  end if;
end $$;

create or replace function public.cost_rate_save(p_org uuid, p_id uuid, p_position text, p_hourly numeric, p_day numeric, p_min numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can set pay rates'; end if;
  if p_hourly is null and p_day is null then raise exception 'Enter an hourly rate, a day rate, or both'; end if;
  if p_id is null then
    insert into public.cost_rates (org_id, position, hourly_rate, day_rate, min_hours, updated_by)
    values (p_org, trim(p_position), p_hourly, p_day, p_min, auth.uid()) returning id into v;
  else
    update public.cost_rates set position = trim(p_position), hourly_rate = p_hourly, day_rate = p_day, min_hours = p_min,
      updated_by = auth.uid(), updated_at = now() where id = p_id and org_id = p_org and removed_at is null returning id into v;
    if v is null then raise exception 'Rate not found'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'There is already a rate for that position';
end $$;

create or replace function public.cost_rate_remove(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can set pay rates'; end if;
  update public.cost_rates set removed_at = now(), updated_by = auth.uid() where id = p_id and org_id = p_org and removed_at is null;
end $$;

create or replace function public.job_cost_line_save(p_org uuid, p_event uuid, p_category text, p_kind text, p_description text, p_qty numeric, p_unit_cost numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.job_is_approver(p_org) or not exists (select 1 from public.events where id = p_event and production_org = p_org) then
    raise exception 'Only this company''s job-costing approvers can add costs to its shows'; end if;
  insert into public.job_cost_lines (event_id, org_id, category, kind, description, qty, unit_cost, created_by)
  values (p_event, p_org, p_category, p_kind, trim(p_description), coalesce(p_qty, 1), p_unit_cost, auth.uid()) returning id into v;
  return v;
end $$;

create or replace function public.job_cost_line_remove(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.job_is_approver(p_org) then raise exception 'Only this company''s job-costing approvers can change costs'; end if;
  update public.job_cost_lines set removed_at = now() where id = p_id and org_id = p_org and removed_at is null;
  if not found then raise exception 'Cost line not found'; end if;
end $$;

create or replace function public.job_subrental_save(p_org uuid, p_event uuid, p_id uuid, p_vendor text, p_items text, p_cost numeric,
  p_po text, p_out date, p_return date, p_status text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.job_is_approver(p_org) or not exists (select 1 from public.events where id = p_event and production_org = p_org) then
    raise exception 'Only this company''s job-costing approvers can manage sub-rentals'; end if;
  if p_id is null then
    insert into public.job_subrentals (event_id, org_id, vendor, items, cost, po_number, out_date, return_date, status, created_by)
    values (p_event, p_org, trim(p_vendor), trim(p_items), p_cost, nullif(trim(p_po), ''), p_out, p_return, coalesce(p_status, 'hold'), auth.uid()) returning id into v;
  else
    update public.job_subrentals set vendor = trim(p_vendor), items = trim(p_items), cost = p_cost, po_number = nullif(trim(p_po), ''),
      out_date = p_out, return_date = p_return, status = coalesce(p_status, status), updated_at = now()
      where id = p_id and event_id = p_event and org_id = p_org returning id into v;
    if v is null then raise exception 'Sub-rental not found'; end if;
  end if;
  return v;
end $$;

-- Office decision on a show-site add-on: approve with the client price (office sets it), or decline with a reason.
create or replace function public.job_addon_decide(p_id uuid, p_approve boolean, p_unit_price numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.job_addons;
begin
  select * into a from public.job_addons where id = p_id for update;
  if a.id is null or not public.job_is_approver(a.org_id) then raise exception 'Only this company''s job-costing approvers can decide add-ons'; end if;
  if a.status <> 'submitted' then raise exception 'This add-on was already decided'; end if;
  if p_approve then
    if p_unit_price is null or p_unit_price < 0 then raise exception 'Set the price to bill the client'; end if;
    update public.job_addons set status = 'approved', unit_price = round(p_unit_price, 2), decided_by = auth.uid(), decided_at = now() where id = p_id;
  else
    if coalesce(trim(p_reason), '') = '' then raise exception 'Say why it is declined'; end if;
    update public.job_addons set status = 'declined', decline_reason = left(trim(p_reason), 400), decided_by = auth.uid(), decided_at = now() where id = p_id;
  end if;
  if a.requested_by is not null then
    insert into public.notifications (user_id, kind, title, link)
    values (a.requested_by, 'job_addon_decided', left(case when p_approve then 'Add-on approved: ' else 'Add-on declined: ' end || a.title, 240), '/events/' || a.event_id);
  end if;
end $$;

-- Approved add-ons go onto the show's newest draft invoice (or a new draft), as change-order lines.
create or replace function public.job_addons_bill(p_org uuid, p_event uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invoices; add_lines jsonb; m record; n int;
begin
  if not public.job_is_approver(p_org) or not exists (select 1 from public.events where id = p_event and production_org = p_org) then
    raise exception 'Only this company''s job-costing approvers can bill add-ons'; end if;
  if not exists (select 1 from public.quotes where event_id = p_event and status = 'approved') then raise exception 'Invoices open after the quote is approved'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('label', left('Show-site add-on: ' || title, 200), 'qty', qty, 'rate', unit_price) order by logged_at), '[]'::jsonb), count(*)
    into add_lines, n from public.job_addons where event_id = p_event and status = 'approved';
  if n = 0 then raise exception 'There are no approved add-ons to bill'; end if;
  select * into inv from public.invoices where event_id = p_event and status = 'draft' order by created_at desc limit 1 for update;
  if inv.id is null then
    select * into m from public.money_lines(add_lines);
    insert into public.invoices (event_id, kind, lines, subtotal, tax_rate, total, status, created_by)
    values (p_event, 'final', m.clean, m.subtotal, 0, m.subtotal, 'draft', auth.uid()) returning * into inv;
  else
    select * into m from public.money_lines(inv.lines || add_lines);
    update public.invoices set lines = m.clean, subtotal = m.subtotal, total = round(m.subtotal * (1 + tax_rate / 100), 2) where id = inv.id;
  end if;
  update public.job_addons set status = 'billed', invoice_id = inv.id where event_id = p_event and status = 'approved';
  return inv.id;
end $$;

-- ---------- crew on phones (queued offline; every call carries the tap time and a unique key) ----------
-- Who may log an add-on on a show: confirmed crew on it, and members of its production company.
create or replace function public.job_on_show(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from public.offers o where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed')
    or exists (select 1 from public.events e where e.id = p_event and public.is_member(e.production_org)))
$$;

create or replace function public.job_addon_submit(p_event uuid, p_key uuid, p_title text, p_qty numeric, p_note text, p_photo_path text, p_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; e public.events; at timestamptz;
begin
  if p_key is null then raise exception 'Missing key'; end if;
  select id into v from public.job_addons where client_key = p_key;
  if v is not null then
    if not exists (select 1 from public.job_addons where id = v and requested_by = auth.uid()) then raise exception 'Missing key'; end if;
    return v; -- a retried send from the phone's queue: already saved
  end if;
  if not public.job_on_show(p_event) then raise exception 'Only crew booked on this show can log add-ons'; end if;
  select * into e from public.events where id = p_event;
  -- The photo must be this person's own upload for this show (bucket path: <event>/<user>/<key>.jpg).
  if p_photo_path is not null and p_photo_path <> p_event::text || '/' || auth.uid()::text || '/' || p_key::text || '.jpg' then
    raise exception 'Photo does not belong to this add-on'; end if;
  -- Phone time is trusted only within the last 3 days and not in the future.
  at := case when p_at is null or p_at > now() + interval '5 minutes' or p_at < now() - interval '3 days' then now() else p_at end;
  insert into public.job_addons (client_key, event_id, org_id, title, qty, note, photo_path, requested_by, logged_at)
  values (p_key, p_event, e.production_org, trim(p_title), coalesce(p_qty, 1), nullif(trim(p_note), ''), p_photo_path, auth.uid(), at)
  returning id into v;
  insert into public.notifications (user_id, kind, title, link)
  select distinct u.user_id, 'job_addon', left('Add-on to approve on ' || e.name || ': ' || trim(p_title), 240), '/data/' || e.id
  from (select m.user_id from public.memberships m where m.org_id = e.production_org and m.role = 'admin'
        union select a.user_id from public.job_approvers a join public.job_settings s on s.org_id = a.org_id
          where a.org_id = e.production_org and a.removed_at is null and s.approver_mode = 'admins_and_listed') u;
  return v;
end $$;

-- Queued check-in / check-out by the show lead: same rules as record_attendance, but with the tap time and an
-- idempotency key, so a tap made without signal is recorded at the time it happened, once.
create or replace function public.job_record_attendance(p_offer uuid, p_action text, p_at timestamptz, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; a public.attendance; early boolean; t time; tz text;
begin
  if p_key is null then raise exception 'Missing key'; end if;
  if exists (select 1 from public.job_offline_keys where client_key = p_key and user_id = auth.uid()) then return; end if;
  if exists (select 1 from public.job_offline_keys where client_key = p_key) then raise exception 'Missing key'; end if;
  if p_at is null or p_at > now() + interval '5 minutes' or p_at < now() - interval '24 hours' then
    raise exception 'This tap is too old to record automatically; correct the time on the attendance sheet'; end if;
  select * into o from public.offers where id = p_offer;
  if o.id is null or not public.lead_covers(p_offer) then raise exception 'Only the assigned lead can check crew in or out'; end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed crew can be checked in'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  select value = 'true' into early from public.pilot_settings where key = 'allow_early_checkin';
  if r.work_date > public.pilot_today() and not coalesce(early, false) then raise exception 'Check-in opens on show day'; end if;
  tz := coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago');
  t := (p_at at time zone tz)::time(0);
  select * into a from public.attendance where offer_id = p_offer for update;
  if p_action = 'in' then
    if a.time_in is not null then raise exception 'Already checked in'; end if;
    insert into public.attendance (offer_id, event_id, time_in, in_by, in_source) values (p_offer, o.event_id, t, auth.uid(), 'app')
    on conflict (offer_id) do update set time_in = t, in_by = auth.uid(), in_source = 'app', updated_at = now();
  elsif p_action = 'out' then
    if a.time_in is null then raise exception 'Check in first'; end if;
    if a.time_out is not null then raise exception 'Already checked out'; end if;
    update public.attendance set time_out = t, out_by = auth.uid(), out_source = 'app', updated_at = now() where offer_id = p_offer;
  else raise exception 'Unknown action';
  end if;
  insert into public.attendance_log (offer_id, event_id, action, old_in, old_out, new_in, new_out, by_user)
  values (p_offer, o.event_id, p_action, a.time_in, a.time_out, case when p_action = 'in' then t else a.time_in end, case when p_action = 'out' then t end, auth.uid());
  insert into public.job_offline_keys (client_key, user_id, action) values (p_key, auth.uid(), 'attendance_' || p_action);
end $$;

-- The overtime threshold for a show (no pay information), so leads and crew can be warned before overtime starts.
create or replace function public.job_ot_threshold(p_event uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  -- null when the caller has no part in the show, or the company turned overtime off; 10 h until a company sets a rule.
  select case when public.event_role(p_event) is null then null when s.org_id is null then 10 else s.ot1_after end
  from public.events e left join public.job_settings s on s.org_id = e.production_org where e.id = p_event
$$;

-- ---------- add-on photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-addons', 'job-addons', false, 3145728, array['image/jpeg']) on conflict (id) do nothing;

-- Path <event>/<user>/<key>.jpg. Upload: crew booked on the show (or its production members), into their own folder.
-- Read: the uploader, and the production company's job-costing approvers.
create or replace function public.job_photo_access(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(p_name, '/'); ev uuid; org uuid;
begin
  if array_length(parts, 1) <> 3 or parts[3] !~ '^[0-9a-f-]{36}\.jpg$' then return false; end if;
  begin ev := parts[1]::uuid; exception when others then return false; end;
  select production_org into org from public.events where id = ev;
  if org is null then return false; end if;
  if p_write then return parts[2] = auth.uid()::text and public.job_on_show(ev); end if;
  return parts[2] = auth.uid()::text or public.job_is_approver(org);
end $$;
create policy job_addons_photo_read on storage.objects for select to authenticated using (bucket_id = 'job-addons' and public.job_photo_access(name, false));
create policy job_addons_photo_write on storage.objects for insert to authenticated with check (bucket_id = 'job-addons' and public.job_photo_access(name, true));

-- Phone alerts: add-on notices count as work updates (same list as 20261229010000, plus the two job kinds).
create or replace function public.push_level_of(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('offer', 'call_change', 'schedule_changed', 'event_canceled', 'checkin_due', 'unavailable') then 'urgent'
    when p_kind in ('qr_new', 'quote', 'qr_quoted', 'quote_approved', 'quote_changes', 'qr_selected', 'qr_declined', 'qr_closed',
      'staffing', 'staffing_returned', 'offer_confirmed', 'offer_declined', 'crew_confirmed', 'call_change_ok', 'event_updated',
      'change_request', 'change_proposed', 'change_approved', 'change_declined', 'change_revisions', 'lead', 'task',
      'hours', 'hours_approved', 'hours_correction', 'invoice', 'labor_invoice', 'labor_invoice_paid', 'labor_invoice_void',
      'crew_invoice', 'crew_paid', 'rental_new', 'rental_quoted', 'rental_accepted', 'rental_declined', 'rental_cancelled',
      'rental_closed', 'rental_delivered', 'rental_returned', 'invoice_needed', 'recap_ready', 'message', 'signup_join', 'job_addon', 'job_addon_decided') then 'work'
    else 'all' end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array['job_is_approver(uuid)', 'job_pay(numeric,numeric,numeric,numeric,numeric,numeric,numeric,numeric)', 'job_numbers(uuid)',
    'trg_job_audit()', 'job_on_show(uuid)', 'job_photo_access(text,boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['job_overview(uuid)', 'job_show(uuid,uuid)', 'job_settings_get(uuid)',
    'job_settings_save(uuid,numeric,numeric,numeric,numeric,text)', 'job_approver_set(uuid,uuid,boolean)',
    'cost_rate_save(uuid,uuid,text,numeric,numeric,numeric)', 'cost_rate_remove(uuid,uuid)',
    'job_cost_line_save(uuid,uuid,text,text,text,numeric,numeric)', 'job_cost_line_remove(uuid,uuid)',
    'job_subrental_save(uuid,uuid,uuid,text,text,numeric,text,date,date,text)', 'job_addon_decide(uuid,boolean,numeric,text)',
    'job_addons_bill(uuid,uuid)', 'job_addon_submit(uuid,uuid,text,numeric,text,text,timestamptz)',
    'job_record_attendance(uuid,text,timestamptz,uuid)', 'job_ot_threshold(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- job_photo_access is used inside storage policies, which run as the signed-in user.
grant execute on function public.job_photo_access(text, boolean) to authenticated;
grant execute on function public.job_on_show(uuid), public.job_is_approver(uuid) to authenticated;
