do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.orgs (id uuid primary key, name text, kind text);
create table public.memberships (org_id uuid, user_id uuid, role text);
create function public.is_org_admin(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid() and role = 'admin') $$;
create function public.pilot_today() returns date language sql stable as $$ select date '2026-12-11' $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
insert into auth.users select ('00000000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 4) n;
insert into public.orgs values ('10000000-0000-4000-8000-000000000001','Coastline Crew Co','labor'),('10000000-0000-4000-8000-000000000002','Brightline','production'),('10000000-0000-4000-8000-000000000003','Planner','planner');
insert into public.memberships values ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','admin'),('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','member'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','admin'),('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','admin');
