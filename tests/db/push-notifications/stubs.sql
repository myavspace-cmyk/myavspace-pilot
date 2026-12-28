do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$; do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth; create schema vault; create schema net; create schema cron;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to public;
create table public.pilot_settings (key text primary key, value text not null);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  event_id uuid, kind text not null, title text not null, link text, read_at timestamptz, created_at timestamptz not null default now());
create table vault.decrypted_secrets (name text, decrypted_secret text);
create table net.calls (url text, headers jsonb, at timestamptz default now());
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls(url, headers) values (url, headers) returning 1::bigint $$;
create table cron.jobs (name text, sched text, cmd text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) returning 1::bigint $$;
grant usage on schema public to anon, authenticated, service_role;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','a@example.test'),('00000000-0000-0000-0000-00000000000b','b@example.test');
