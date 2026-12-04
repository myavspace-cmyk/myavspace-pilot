
create extension if not exists pgcrypto with schema extensions;

create type public.org_kind as enum ('planner','production','labor');

create table public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind public.org_kind not null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  email text,
  phone text,
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.orgs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  primary key (org_id, user_id)
);

create table public.labor_roster (
  labor_org uuid not null references public.orgs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (labor_org, user_id)
);

create table public.pilot_invites (
  email text primary key,
  full_name text,
  org_id uuid references public.orgs on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  freelancer_of uuid references public.orgs on delete cascade,
  invited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (org_id is not null or freelancer_of is not null)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  venue text,
  city text,
  start_date date not null,
  end_date date not null,
  planner_org uuid not null references public.orgs,
  production_org uuid not null references public.orgs,
  labor_org uuid references public.orgs,
  status text not null default 'quoted',
  created_at timestamptz not null default now()
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  title text not null,
  amount numeric(12,2) not null,
  status text not null default 'sent' check (status in ('sent','approved','declined')),
  approved_by uuid references auth.users,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.staffing_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  labor_org uuid references public.orgs,
  position text not null,
  work_date date not null,
  call_time time not null,
  hours numeric(5,2) not null default 10,
  headcount int not null default 1 check (headcount > 0),
  status text not null default 'draft' check (status in ('draft','routed','filled')),
  routed_by uuid references auth.users,
  routed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.staffing_requests on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  freelancer_id uuid not null references auth.users on delete cascade,
  status text not null default 'sent' check (status in ('sent','confirmed','declined')),
  sent_by uuid references auth.users,
  sent_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (request_id, freelancer_id)
);

-- Freelancer pay lives in its own table so row rules can hide it from planners and production.
create table public.offer_pay (
  offer_id uuid primary key references public.offers on delete cascade,
  pay_rate numeric(10,2) not null,
  pay_unit text not null default 'hour'
);

create table public.event_files (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  name text not null,
  storage_path text not null unique,
  uploaded_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table public.activity (
  id bigint generated always as identity primary key,
  event_id uuid references public.events on delete cascade,
  actor uuid references auth.users,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index on public.memberships (user_id);
create index on public.labor_roster (user_id);
create index on public.quotes (event_id);
create index on public.staffing_requests (event_id);
create index on public.offers (freelancer_id);
create index on public.offers (event_id);
create index on public.event_files (event_id);
create index on public.activity (event_id);

-- ---------- helper functions ----------
create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid());
$$;

create or replace function public.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'admin');
$$;

create or replace function public.event_role(p_event uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_member(e.planner_org) then 'planner'
    when public.is_member(e.production_org) then 'production'
    when e.labor_org is not null and public.is_member(e.labor_org) then 'labor'
    when exists (select 1 from public.offers o where o.event_id = e.id and o.freelancer_id = auth.uid() and o.status <> 'declined') then 'freelancer'
  end
  from public.events e where e.id = p_event;
$$;

create or replace function public.can_view_event(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.event_role(p_event) is not null;
$$;

create or replace function public.safe_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

create or replace function public.log_activity(p_event uuid, p_action text, p_detail text) returns void
language sql security definer set search_path = '' as $$
  insert into public.activity (event_id, actor, action, detail) values (p_event, auth.uid(), p_action, p_detail);
$$;
revoke execute on function public.log_activity(uuid, text, text) from public, anon, authenticated;

-- ---------- row level security ----------
alter table public.orgs enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.labor_roster enable row level security;
alter table public.pilot_invites enable row level security;
alter table public.events enable row level security;
alter table public.quotes enable row level security;
alter table public.staffing_requests enable row level security;
alter table public.offers enable row level security;
alter table public.offer_pay enable row level security;
alter table public.event_files enable row level security;
alter table public.activity enable row level security;

create policy orgs_select on public.orgs for select to authenticated using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id) and public.can_view_event(e.id))
  or (kind = 'labor' and exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind = 'production'))
);

create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id where a.user_id = auth.uid() and b.user_id = profiles.id)
  or exists (select 1 from public.labor_roster r where r.user_id = profiles.id and public.is_member(r.labor_org))
);
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy memberships_select on public.memberships for select to authenticated using (user_id = auth.uid() or public.is_member(org_id));

create policy roster_select on public.labor_roster for select to authenticated using (user_id = auth.uid() or public.is_member(labor_org));

create policy invites_select on public.pilot_invites for select to authenticated using (
  public.is_org_admin(org_id) or public.is_org_admin(freelancer_of)
);

create policy events_select on public.events for select to authenticated using (public.can_view_event(id));

create policy quotes_select on public.quotes for select to authenticated using (public.event_role(event_id) in ('planner','production'));

create policy staffing_select on public.staffing_requests for select to authenticated using (
  public.event_role(event_id) in ('planner','production')
  or (labor_org is not null and status <> 'draft' and public.is_member(labor_org))
  or exists (select 1 from public.offers o where o.request_id = staffing_requests.id and o.freelancer_id = auth.uid())
);

create policy offers_select on public.offers for select to authenticated using (
  freelancer_id = auth.uid()
  or public.event_role(event_id) in ('production','labor')
);

create policy offer_pay_select on public.offer_pay for select to authenticated using (
  exists (
    select 1 from public.offers o join public.staffing_requests s on s.id = o.request_id
    where o.id = offer_pay.offer_id and (o.freelancer_id = auth.uid() or public.is_member(s.labor_org))
  )
);

create policy files_select on public.event_files for select to authenticated using (public.can_view_event(event_id));
create policy files_insert on public.event_files for insert to authenticated with check (
  uploaded_by = auth.uid() and public.event_role(event_id) in ('planner','production','labor')
);

create policy activity_select on public.activity for select to authenticated using (public.can_view_event(event_id));

-- anon gets nothing
revoke all on all tables in schema public from anon;
