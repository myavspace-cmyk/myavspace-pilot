-- Minimal stand-ins (shapes as in production) for a local check of 20261230020000_test_accounts.sql.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to public;
create type public.org_kind as enum ('planner','production','labor');
create table public.pilot_settings (key text primary key, value text);
create table public.orgs (id uuid primary key default gen_random_uuid(), name text not null, kind public.org_kind not null, listed boolean not null default false);
create table public.memberships (org_id uuid references public.orgs, user_id uuid references auth.users, role text not null default 'member', department text, primary key (org_id, user_id));
create table public.profiles (id uuid primary key references auth.users, full_name text, email text, role_title text, discoverable boolean not null default false);
create table public.labor_roster (labor_org uuid references public.orgs, user_id uuid references auth.users, staff boolean not null default false, primary key (labor_org, user_id));
create table public.pilot_invites (email text primary key, full_name text, org_id uuid, role text not null default 'member', invited_by uuid,
  freelancer_of uuid, platform_admin boolean not null default false, independent boolean not null default false,
  check (org_id is not null or freelancer_of is not null or platform_admin or independent));
create table public.account_controls (user_id uuid primary key, approval text, updated_at timestamptz);
create table public.email_types (key text primary key); insert into public.email_types values ('generic');
create table public.email_outbox (id bigserial primary key, type_key text references public.email_types(key), user_id uuid, to_email text not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')), skip_reason text);
create table public.admin_members (user_id uuid primary key, role text, permissions text[], fresh boolean default true);
create table public.admin_audit (id bigserial primary key, admin_id uuid, action text, target_type text, target_id text, after jsonb);
create table public.events (id uuid primary key default gen_random_uuid(), name text, venue text, city text);
create table public.staffing_requests (id uuid primary key default gen_random_uuid(), position text, work_date date default current_date, call_time time default '08:00', hours numeric);
create table public.gigs (id uuid primary key default gen_random_uuid(), request_id uuid references public.staffing_requests, event_id uuid references public.events,
  labor_org uuid references public.orgs, rate numeric, notes text, status text default 'open', moderated_at timestamptz, created_at timestamptz default now());
create table public.gig_applications (gig_id uuid, user_id uuid, status text);
create table public.jobs (id uuid primary key default gen_random_uuid(), org_id uuid references public.orgs, title text, status text default 'open');
create table public.classes (id uuid primary key default gen_random_uuid(), org_id uuid references public.orgs, title text, instructor text, provider text, class_date date default current_date + 3,
  start_time time default '09:00', duration text, format text, location text, price numeric, seats int, level text, description text, status text default 'open', moderated_at timestamptz);
create table public.class_registrations (class_id uuid, user_id uuid, status text);
create table public.posts (id uuid primary key default gen_random_uuid(), org_id uuid references public.orgs, body text);
alter table public.jobs enable row level security; alter table public.classes enable row level security;
alter table public.posts enable row level security; alter table public.gigs enable row level security;
grant select on public.jobs, public.classes, public.posts, public.gigs to authenticated;
create policy jobs_select on public.jobs for select to authenticated using (status = 'open');
create policy classes_select on public.classes for select to authenticated using (status = 'open');
create policy posts_select on public.posts for select to authenticated using (true);
create policy gigs_select on public.gigs for select to authenticated using (true);
create function public.is_member(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid()) $$;
create function public.is_pilot_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select current_setting('test.admin_session', true) = 'on' and exists (select 1 from public.admin_members where user_id = auth.uid()) $$;
create function public.admin_require() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not exists (select 1 from public.admin_members where user_id = auth.uid()) then raise exception 'ADMIN_DENIED'; end if; end $$;
create function public.admin_require(p_perm text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not exists (select 1 from public.admin_members where user_id = auth.uid() and (role = 'super_admin' or p_perm = any(permissions))) then raise exception 'ADMIN_DENIED'; end if; end $$;
create function public.admin_require_fresh(p_perm text) returns void language plpgsql stable security definer set search_path = '' as $$
begin perform public.admin_require(p_perm); if not (select fresh from public.admin_members where user_id = auth.uid()) then raise exception 'REAUTH_REQUIRED: confirm'; end if; end $$;
create function public.admin_require_super(p_fresh boolean) returns void language plpgsql stable security definer set search_path = '' as $$
begin perform public.admin_require(); if not exists (select 1 from public.admin_members where user_id = auth.uid() and role = 'super_admin') then raise exception 'ADMIN_DENIED: only a Super Admin'; end if;
  if p_fresh and not (select fresh from public.admin_members where user_id = auth.uid()) then raise exception 'REAUTH_REQUIRED: confirm'; end if; end $$;
create function public.admin_audit_write(p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb, p_reason text) returns void
language sql security definer set search_path = '' as $$ insert into public.admin_audit (admin_id, action, target_type, target_id, after) values (auth.uid(), p_action, p_target_type, p_target_id, p_after) $$;
create function public.event_role(p uuid) returns text language sql stable as $$ select null::text $$;
create function public.pilot_today() returns date language sql stable as $$ select current_date $$;
-- auth.users triggers as in production: invite gate + profile creation.
create function public.enforce_pilot_invite() returns trigger language plpgsql security definer set search_path = '' as $$
begin if not exists (select 1 from public.pilot_invites where lower(email) = lower(new.email)) then raise exception 'invite-only'; end if; return new; end $$;
create function public.accept_pilot_invite() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.profiles (id, full_name, email) values (new.id, split_part(new.email, '@', 1), new.email) on conflict do nothing;
  insert into public.account_controls values (new.id, 'pending', now()) on conflict do nothing; return new; end $$;
create trigger pilot_invite_gate before insert on auth.users for each row execute function public.enforce_pilot_invite();
create trigger pilot_invite_accept after insert on auth.users for each row execute function public.accept_pilot_invite();
