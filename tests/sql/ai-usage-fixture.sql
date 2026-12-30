-- Minimal disposable PostgreSQL fixture for exercising the real migration.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function public.admin_require(text) returns void language plpgsql as $$
begin
  if auth.uid() is distinct from '00000000-0000-4000-8000-000000000001'::uuid
    then raise exception 'Not authorized'; end if;
end $$;
create table public.orgs (id uuid primary key, kind text not null);
create table public.memberships (org_id uuid not null, user_id uuid not null);
create table public.plans (code text primary key, acct text not null, status text not null, limits jsonb not null, monthly_price numeric default 0, annual_price numeric default 0, pct numeric default 0);
create table public.sandbox_plans (
  payer uuid primary key, payer_kind text, plan text, status text, trial_ends date, expires_on date
);
insert into public.plans (code,acct,status,limits) values
  ('free_basic','free','active','{"ai_voice_minutes":5,"ai_text_messages":20,"ai_advanced":0}'),
  ('co_flat','production','active','{"ai_voice_minutes":60,"ai_text_messages":200,"ai_advanced":1}');
insert into public.orgs values ('00000000-0000-4000-8000-000000000010','production');
insert into public.memberships values ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000002');
insert into public.sandbox_plans values
  ('00000000-0000-4000-8000-000000000010','org','co_flat','active',null,null);

create table public.test_accounts (ws_key text primary key, user_id uuid unique not null);
insert into public.test_accounts values
  ('event_planner','00000000-0000-4000-8000-000000000101'),
  ('freelancer','00000000-0000-4000-8000-000000000102'),
  ('labor_department','00000000-0000-4000-8000-000000000103'),
  ('labor_provider','00000000-0000-4000-8000-000000000104'),
  ('production','00000000-0000-4000-8000-000000000105'),
  ('staff','00000000-0000-4000-8000-000000000106');

create table auth.users (id uuid primary key);
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
update public.plans set monthly_price = 300 where code = 'co_flat';
