-- Disposable PostgreSQL fixture for the company branding migrations.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema storage;
create table storage.buckets(id text primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to public;
create table public.orgs(id uuid primary key, kind text not null);
create table public.test_members(org_id uuid, user_id uuid, admin boolean not null);
create function public.is_member(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.test_members where org_id = p_org and user_id = auth.uid())
$$;
create function public.is_org_admin(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.test_members where org_id = p_org and user_id = auth.uid() and admin)
$$;
insert into public.orgs values
 ('10000000-0000-4000-8000-000000000001', 'production'), ('10000000-0000-4000-8000-000000000002', 'labor');
insert into public.test_members values
 ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', true),
 ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', false),
 ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003', true);
