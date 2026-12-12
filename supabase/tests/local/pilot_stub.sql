-- Minimal stand-ins for pilot objects used by the new migrations (local throwaway tests only; never run on the pilot).
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
create table public.pilot_settings (key text primary key, value text); insert into public.pilot_settings values ('timezone','America/Chicago');
create table public.feature_flags (key text primary key, name text, description text, routes text[] default '{}', status text default 'on',
  emergency_off boolean default false, allow_users uuid[] default '{}', block_users uuid[] default '{}', rollout_pct int default 100);
create function public.feature_enabled(p_key text, p_user uuid) returns boolean language plpgsql stable as $$
declare f public.feature_flags; begin
  select * into f from public.feature_flags where key = p_key; if not found then return true; end if;
  if f.emergency_off then return false; end if;
  if p_user is not null and p_user = any(f.allow_users) then return true; end if;
  return f.status <> 'off'; end $$;
create table public.orgs (id uuid primary key, name text, kind text);
create table public.memberships (org_id uuid, user_id uuid, role text, department text);
create table public.labor_roster (labor_org uuid, user_id uuid, staff boolean default false);
create table public.events (id uuid primary key, name text, start_date date, end_date date, planner_org uuid, production_org uuid);
create table public.staffing_requests (id uuid primary key default gen_random_uuid(), event_id uuid references public.events, labor_org uuid, position text, work_date date, room text);
create table public.offers (id uuid primary key default gen_random_uuid(), request_id uuid, event_id uuid, freelancer_id uuid, status text);
create table public.activity (id bigserial primary key, event_id uuid, actor uuid, action text, detail text, created_at timestamptz default now());
create table public.notifications (id bigserial primary key, user_id uuid, event_id uuid, kind text, title text, link text);
create function public.is_member(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.memberships where org_id = p and user_id = auth.uid()) $$;
create function public.is_labor_coordinator(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.memberships where org_id = p and user_id = auth.uid() and (role = 'admin' or department = 'labor')) $$;
create function public.handles_crew(p uuid) returns boolean language sql stable as $$ select case when exists (select 1 from public.orgs where id = p and kind = 'production') then public.is_labor_coordinator(p) else public.is_member(p) end $$;
create function public.is_inhouse_tech(p uuid) returns boolean language sql stable as $$ select not public.is_labor_coordinator(p) and exists (select 1 from public.labor_roster where labor_org = p and user_id = auth.uid() and staff) $$;
create function public.notify_user(u uuid, e uuid, k text, t text, l text) returns void language sql as $$ insert into public.notifications (user_id, event_id, kind, title, link) select u, e, k, t, l where u is distinct from auth.uid() $$;
grant usage on schema public to authenticated, anon;

-- Storage stand-in (the Storage API runs object writes as the caller's role against storage.objects with RLS).
create role service_role bypassrls;
create schema storage; grant usage on schema storage to authenticated, anon, service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner uuid default auth.uid(),
  metadata jsonb, created_at timestamptz not null default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated; grant all on storage.objects, storage.buckets to service_role;
grant usage on schema public to service_role;
-- Profiles stand-in: own-row update policy plus a column grant for an ordinary field (as profile edits would use).
create table public.profiles (id uuid primary key, full_name text);
alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant select on public.profiles, public.orgs to authenticated; grant update (full_name) on public.profiles to authenticated;
