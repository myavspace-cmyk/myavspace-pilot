-- Stand-ins for a local check of 20261227092000 + 20261230040000 (platform logos).
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to public;
create table public.ui_customization (singleton boolean primary key default true, version bigint default 0, logo_version bigint default 0, logo_width int, logo_height int, logo_rgba bytea);
insert into public.ui_customization (singleton) values (true);
create table public.labor_roster (labor_org uuid, user_id uuid); create table public.memberships (org_id uuid, user_id uuid);
create table public.supers (user_id uuid primary key);
create function public.admin_is_super() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.supers where user_id = auth.uid()) $$;
create function public.admin_require_super(p boolean) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.admin_is_super() then raise exception 'ADMIN_DENIED'; end if; end $$;
create table public.audit (action text, target text);
create function public.admin_audit_write(a text, t text, i text, b jsonb, af jsonb, r text) returns void language sql security definer set search_path = '' as $$ insert into public.audit values (a, i) $$;
