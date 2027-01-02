create role anon;
create role authenticated;
create role service_role;
create schema auth;
grant usage on schema auth to public;
create table auth.users(id uuid primary key, created_at timestamptz not null);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function public.admin_require(p text) returns void language plpgsql as $$
begin if current_setting('test.admin',true) is distinct from 'yes' then raise exception 'ADMIN_DENIED'; end if; end $$;
create function public.admin_audit_write(text,text,text,jsonb,jsonb,text) returns void language plpgsql as $$ begin return; end $$;
insert into auth.users values
 ('10000000-0000-4000-8000-000000000001',now()-interval '1 day'),
 ('10000000-0000-4000-8000-000000000002',now()+interval '1 minute'),
 ('10000000-0000-4000-8000-000000000003',now()+interval '1 minute');
