-- Minimal stand-ins (shapes copied from the real migrations) for a local check of 20261230010000_job_costing.sql.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, storage, public to anon, authenticated, service_role; grant execute on function auth.uid() to public;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
alter table storage.objects enable row level security; grant select, insert on storage.objects to authenticated;
create type public.org_kind as enum ('planner','production','labor');
create table public.pilot_settings (key text primary key, value text not null);
insert into public.pilot_settings values ('timezone', 'America/New_York');
create table public.orgs (id uuid primary key, name text, kind public.org_kind not null);
create table public.memberships (org_id uuid references public.orgs, user_id uuid references auth.users, role text not null default 'member', department text, primary key (org_id, user_id));
create table public.profiles (id uuid primary key references auth.users, full_name text, email text);
create table public.events (id uuid primary key default gen_random_uuid(), name text not null, venue text, city text, start_date date not null, end_date date not null,
  planner_org uuid not null references public.orgs, production_org uuid not null references public.orgs, labor_org uuid references public.orgs, status text not null default 'quoted');
create table public.staffing_requests (id uuid primary key default gen_random_uuid(), event_id uuid references public.events, labor_org uuid references public.orgs,
  position text not null, work_date date not null, call_time time not null default '08:00', hours numeric(5,2), headcount int not null default 1, status text not null default 'routed');
create table public.offers (id uuid primary key default gen_random_uuid(), request_id uuid references public.staffing_requests, event_id uuid references public.events,
  freelancer_id uuid references auth.users, status text not null default 'confirmed', confirmed_hours numeric(5,2));
create table public.worked_hours (offer_id uuid primary key references public.offers, event_id uuid, time_in time, time_out time, break_min int, hours numeric(5,2), note text,
  status text not null default 'submitted', submitted_at timestamptz default now(), reviewed_by uuid, reviewed_at timestamptz, review_note text);
create table public.attendance (offer_id uuid primary key references public.offers, event_id uuid not null, time_in time, time_out time, in_by uuid, out_by uuid,
  in_source text check (in_source in ('app','paper','correction')), out_source text check (out_source in ('app','paper','correction')), updated_at timestamptz not null default now());
create table public.attendance_log (id uuid primary key default gen_random_uuid(), offer_id uuid not null, event_id uuid not null, action text not null check (action in ('in','out','correction','paper')),
  old_in time, old_out time, new_in time, new_out time, by_user uuid, at timestamptz default now());
create table public.show_leads (event_id uuid, work_date date, scope_org uuid, lead_user uuid);
create table public.quotes (id uuid primary key default gen_random_uuid(), event_id uuid references public.events, status text not null, approved_rev int);
create table public.quote_revisions (quote_id uuid references public.quotes, event_id uuid, rev int, subtotal numeric(12,2) not null, primary key (quote_id, rev));
create table public.invoices (id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events, number text default 'INV-1',
  kind text not null default 'final', lines jsonb not null default '[]', subtotal numeric(12,2) not null default 0, tax_rate numeric(6,3) not null default 0,
  total numeric(12,2) not null default 0, status text not null default 'draft', created_by uuid, created_at timestamptz not null default now());
create table public.labor_invoices (id uuid primary key default gen_random_uuid(), number text, event_id uuid, labor_org uuid references public.orgs, production_org uuid,
  total numeric(12,2), status text not null default 'sent', created_at timestamptz default now());
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, title text not null, link text, read_at timestamptz, created_at timestamptz default now());
create function public.is_member(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid()) $$;
create function public.is_org_admin(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid() and role = 'admin') $$;
create function public.event_role(p_event uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when public.is_member(e.planner_org) then 'planner' when public.is_member(e.production_org) then 'production'
    when exists (select 1 from public.offers o where o.event_id = e.id and o.freelancer_id = auth.uid() and o.status <> 'declined') then 'freelancer' end
  from public.events e where e.id = p_event $$;
create function public.pilot_today() returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago'))::date $$;
create function public.lead_covers(p_offer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id
    join public.show_leads l on l.event_id = o.event_id and l.work_date = r.work_date
    where o.id = p_offer and l.lead_user = auth.uid() and (l.scope_org = e.production_org or l.scope_org = r.labor_org)) $$;
create function public.money_lines(p_lines jsonb, out clean jsonb, out subtotal numeric) language plpgsql immutable set search_path = '' as $$
declare l jsonb; begin clean := '[]'; subtotal := 0;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    if coalesce(trim(l->>'label'), '') <> '' then
      clean := clean || jsonb_build_array(jsonb_build_object('label', left(trim(l->>'label'), 200), 'qty', (l->>'qty')::numeric, 'rate', (l->>'rate')::numeric));
      subtotal := subtotal + (l->>'qty')::numeric * (l->>'rate')::numeric; end if; end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'Add at least one line'; end if; subtotal := round(subtotal, 2); end $$;
create function public.admin_audit_immutable() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'Audit records cannot be changed or deleted'; end $$;
create function public.push_level_of(p_kind text) returns text language sql immutable as $$ select 'all' $$;
