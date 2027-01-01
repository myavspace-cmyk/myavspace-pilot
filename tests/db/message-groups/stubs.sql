-- Stand-ins for the Supabase schemas and the existing functions the migration calls. Local check only.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth; create schema storage;
grant usage on schema auth, storage to authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text);
alter table storage.objects enable row level security;
grant select, insert on storage.objects to authenticated;
create table public.profiles (id uuid primary key references auth.users on delete cascade, full_name text, email text, avatar_path text, avatar_pos text);
create table public.account_controls (user_id uuid primary key, approval text, blocked boolean, suspended_until timestamptz);
create function public.my_account_state() returns table (approval text, blocked boolean, suspended_until timestamptz, reason text) language sql stable security definer set search_path = '' as $$
  select coalesce(c.approval, 'approved'), coalesce(c.blocked, false), case when c.suspended_until > now() then c.suspended_until end, null::text
  from (select auth.uid() as id) me left join public.account_controls c on c.user_id = me.id where auth.uid() is not null $$;
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, event_id uuid, kind text not null, title text not null, link text, read_at timestamptz, created_at timestamptz not null default now());
create function public.notify_user(p_user uuid, p_event uuid, p_kind text, p_title text, p_link text) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link) select p_user, p_event, p_kind, left(p_title, 240), p_link where p_user is not null and p_user is distinct from auth.uid() $$;
create table public.admin_members (user_id uuid, role text, status text);
create function public.admin_require(p_perm text) returns void language plpgsql stable as $$ begin if not exists (select 1 from public.admin_members where user_id = auth.uid()) then raise exception 'ADMIN_SESSION not_admin'; end if; end $$;
create function public.admin_require_fresh(p_perm text) returns void language plpgsql stable as $$ begin perform public.admin_require(p_perm); if current_setting('test.fresh', true) = 'no' then raise exception 'REAUTH_REQUIRED'; end if; end $$;
create table public.admin_audit (id bigserial primary key, at timestamptz default now(), admin_id uuid, admin_email text, action text not null, target_type text, target_id text, before jsonb, after jsonb, reason text);
create table public.support_tickets (id uuid default gen_random_uuid(), kind text, subject text, body text);
create function public.support_create(p_kind text, p_subject text, p_body text, p_target_type text, p_target_id uuid) returns uuid language sql security definer as $$
  insert into public.support_tickets (kind, subject, body) values (p_kind, p_subject, p_body) returning id $$;
-- a1 creator, b2 sub admin, c3/d4/e5 members, f6 stranger, 99 super admin, 98 other admin (fictional)
insert into auth.users select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['a1','b2','c3','d4','e5','f6','99','98']) x;
insert into public.profiles (id, full_name, email) select id, 'Person ' || right(id::text, 2), 'p' || right(id::text, 2) || '@example.com' from auth.users;
insert into public.admin_members values ('00000000-0000-0000-0000-000000000099', 'super_admin', 'active'), ('00000000-0000-0000-0000-000000000098', 'support_admin', 'active');
