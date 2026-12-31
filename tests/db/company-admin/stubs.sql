-- Stand-ins (shapes as in production) for a local check of 20261231010000_company_admin_signin.sql.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to public;
create type public.org_kind as enum ('planner','production','labor');
create table public.orgs (id uuid primary key, name text not null, kind public.org_kind not null, moderated_at timestamptz);
create table public.memberships (org_id uuid, user_id uuid, role text not null default 'member', primary key (org_id, user_id));
create table public.profiles (id uuid primary key, full_name text);
create table public.plans (code text primary key, monthly_price numeric, pct numeric);
insert into public.plans values ('free', 0, 0), ('co_flat', 300, 0), ('co_pct', 0, 3), ('pl_std', 29.95, 0);
create table public.sandbox_plans (payer uuid primary key, payer_kind text, plan text, status text, expires_on date);
create table public.org_branding (org_id uuid primary key, primary_color text, slogan text, logo_rgba bytea, logo_width int, logo_height int, logo_version bigint default 0);
create table public.org_branding_switch (enabled boolean); insert into public.org_branding_switch values (true);
create function public.org_branding_on() returns boolean language sql stable security definer set search_path = '' as $$ select coalesce((select enabled from public.org_branding_switch), false) $$;
create function public.is_org_admin(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where org_id = p and user_id = auth.uid() and role = 'admin') $$;
create function public.pilot_today() returns date language sql stable as $$ select current_date $$;
create function public.admin_audit_immutable() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'Audit records cannot be changed or deleted'; end $$;
