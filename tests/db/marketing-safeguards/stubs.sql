-- Stand-ins for the tables and helpers the marketing safeguards migration touches (local check only; shapes copied from
-- 20261208102911_communications and 20261208161342_email_notifications). auth.uid() and the admin checks read test settings.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key, full_name text);
create table public.pilot_settings (key text primary key, value text);
create function public.admin_require(p text) returns void language plpgsql as $$
begin if coalesce(current_setting('test.admin', true), '') <> 'yes' then raise exception 'Not allowed'; end if; end $$;
create function public.admin_require_fresh(p text) returns void language plpgsql as $$ begin perform public.admin_require(p); end $$;
create function public.security_alert(a text, b uuid, c text, d text) returns void language sql as $$ select $$;
create function public.email_allowed(p_user uuid, p_category text) returns boolean language sql stable as $$
  select coalesce(current_setting('test.optout', true), '') <> p_user::text $$;
create function public.email_fill(p_text text, p_vars jsonb, p_first text, p_settings jsonb) returns text language sql as $$ select p_text $$;
create table public.comm_templates (
  id uuid primary key default gen_random_uuid(), name text not null, category text not null default 'marketing' check (category in ('service','marketing')),
  subject text not null, body text, link_url text, link_label text, channels text[] not null default array['in_app'], archived boolean not null default false,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid);
create table public.comm_messages (
  id uuid primary key default gen_random_uuid(), name text not null,
  category text not null default 'marketing' check (category in ('service','marketing')),
  subject text not null, body text, link_url text, link_label text,
  channels text[] not null default array['in_app'] check (cardinality(channels) > 0 and channels <@ array['in_app','email']),
  audience jsonb not null default '{}', template_id uuid references public.comm_templates(id) on delete set null,
  status text not null default 'draft' check (status in ('draft','pending_approval','scheduled','sending','sent','canceled')),
  scheduled_at timestamptz, confirmed_count int, test_sent_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(), updated_by uuid, updated_at timestamptz not null default now(),
  submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz, review_note text, sent_at timestamptz, send_error text);
create table public.comm_deliveries (
  id bigserial primary key, message_id uuid not null references public.comm_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id), channel text not null, is_test boolean not null default false, status text not null);
create table public.comm_prefs (user_id uuid primary key, unsub_token text not null default md5(random()::text) || md5(random()::text));
create table public.email_types (key text primary key, category text not null, enabled boolean not null default true,
  subject text not null default 'S', body text not null default 'B', button_label text not null default 'Open');
create table public.email_outbox (
  id bigserial primary key, idem_key text not null unique, type_key text not null references public.email_types(key),
  user_id uuid references auth.users(id), to_email text not null, comm_delivery_id bigint, vars jsonb not null default '{}',
  subject text, status text not null default 'queued', skip_reason text, attempts int not null default 0,
  next_attempt_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '3 days',
  locked_at timestamptz, updated_at timestamptz not null default now());
-- The audience is everyone in auth.users; sending just marks the message sent.
create function public.comm_audience(p jsonb) returns table (user_id uuid, email text, full_name text, category text)
language sql stable as $$ select u.id, u.email, null::text, null::text from auth.users u $$;
create function public.comm_is_everyone(p jsonb) returns boolean language sql immutable as $$ select false $$;
create function public.comm_send(p_id uuid) returns int language plpgsql as $$
begin update public.comm_messages set status = 'sent', sent_at = now() where id = p_id; return 1; end $$;
create function public.comm_check(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(p ->> 'subject', ''))) < 2 then raise exception 'Give it a subject'; end if;
  if coalesce(p ->> 'category', '') not in ('service','marketing') then raise exception 'Pick service or marketing'; end if;
  if coalesce(trim(p ->> 'link_url'), '') <> '' and (p ->> 'link_url') !~* '^(https://|/)' then raise exception 'Links must start with https:// or /'; end if;
  if jsonb_array_length(coalesce(p -> 'channels', '[]')) = 0 then raise exception 'Pick at least one channel'; end if;
end $$;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'admin-a@example.test'), ('00000000-0000-0000-0000-00000000000b', 'admin-b@example.test'),
  ('00000000-0000-0000-0000-000000000001', 'member1@example.test');
insert into public.profiles values ('00000000-0000-0000-0000-000000000001', 'Sam Member');
insert into public.pilot_settings values ('email_provider', 'resend'), ('comm_approval_threshold', '25'), ('platform_name', 'MyAVSpace');
insert into public.email_types (key, category) values ('announcement', 'announcement'), ('service_message', 'service'), ('shift_offer', 'transaction');
