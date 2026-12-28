-- Phone pings (Web Push) for in-app notifications. Sorts after 20261228010000_email_verification; depends on neither it
-- nor 20261227210000. Nothing is sent until an admin sets pilot_settings 'push_provider' to 'webpush' AND the worker URL
-- and shared secret are stored in Supabase Vault (see docs/push-setup.md).
--
-- Privacy by design: a push carries NO content. It only wakes the device. The app's service worker then fetches this
-- person's waiting pings over their own signed-in session (GET /api/push -> push_take) and shows them. Push services
-- (Google, Apple, Mozilla, Microsoft) never see titles, links, names or show details.
--
--   * push_subscriptions: one row per device that switched pings on. Endpoints must belong to a known push service.
--   * push_prefs: each member's choice. Default: urgent only, quiet hours 22:00-07:00 (America/New_York), and urgent
--     pings may still come through during quiet hours. Members change all of it in Settings.
--   * push_outbox: queue, filled by a trigger on public.notifications. Quiet-hours pings wait until quiet hours end.
--   * The same people already decided who gets each notification; this only adds a phone ping to it.

insert into public.pilot_settings (key, value) values ('push_provider', 'none') on conflict (key) do nothing;

-- ---------- tables ----------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 20 and 1000),
  device_label text check (device_label is null or length(device_label) <= 80),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures int not null default 0);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create table public.push_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  level text not null default 'urgent' check (level in ('urgent', 'work', 'all')),
  quiet_on boolean not null default true,
  quiet_start time not null default '22:00',
  quiet_end time not null default '07:00',
  urgent_in_quiet boolean not null default true,
  tz text not null default 'America/New_York' check (length(tz) between 3 and 64),
  updated_at timestamptz not null default now());
alter table public.push_prefs enable row level security;
revoke all on public.push_prefs from anon, authenticated;

create table public.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid references public.notifications(id) on delete cascade,
  kind text not null,
  title text not null check (length(title) <= 240),
  link text,
  urgent boolean not null default false,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  send_after timestamptz not null default now(),
  attempts int not null default 0,
  locked_at timestamptz,
  sent_at timestamptz,
  shown_at timestamptz,
  last_error text,
  created_at timestamptz not null default now());
create index push_outbox_due on public.push_outbox (send_after) where status = 'queued';
create index push_outbox_take on public.push_outbox (user_id, sent_at) where status = 'sent' and shown_at is null;
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- ---------- which notifications ping ----------
-- 'urgent' pings by default; 'work' only for members who chose "Urgent + work updates"; everything else only for "All".
create or replace function public.push_level_of(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('offer', 'call_change', 'schedule_changed', 'event_canceled', 'checkin_due', 'unavailable') then 'urgent'
    when p_kind in ('qr_new', 'quote', 'qr_quoted', 'quote_approved', 'quote_changes', 'qr_selected', 'qr_declined', 'qr_closed',
      'staffing', 'staffing_returned', 'offer_confirmed', 'offer_declined', 'crew_confirmed', 'call_change_ok', 'event_updated',
      'change_request', 'change_proposed', 'change_approved', 'change_declined', 'change_revisions', 'lead', 'task',
      'hours', 'hours_approved', 'hours_correction', 'invoice', 'labor_invoice', 'labor_invoice_paid', 'labor_invoice_void',
      'crew_invoice', 'crew_paid', 'rental_new', 'rental_quoted', 'rental_accepted', 'rental_declined', 'rental_cancelled',
      'rental_closed', 'rental_delivered', 'rental_returned', 'invoice_needed', 'recap_ready', 'message', 'signup_join') then 'work'
    else 'all' end $$;

-- When a ping created at p_at may go out, given the member's quiet hours (urgent pings may skip them if allowed).
create or replace function public.push_send_after(p_user uuid, p_urgent boolean, p_at timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare p public.push_prefs; z text; loc timestamp; t time; quiet boolean;
begin
  select * into p from public.push_prefs where user_id = p_user;
  if p.user_id is null then p.quiet_on := true; p.quiet_start := '22:00'; p.quiet_end := '07:00'; p.urgent_in_quiet := true; p.tz := 'America/New_York'; end if;
  if not p.quiet_on or p.quiet_start = p.quiet_end or (p_urgent and p.urgent_in_quiet) then return p_at; end if;
  z := case when exists (select 1 from pg_catalog.pg_timezone_names where name = p.tz) then p.tz else 'America/New_York' end;
  loc := p_at at time zone z; t := loc::time;
  quiet := case when p.quiet_start < p.quiet_end then t >= p.quiet_start and t < p.quiet_end
                else t >= p.quiet_start or t < p.quiet_end end;
  if not quiet then return p_at; end if;
  -- Next time the clock reaches quiet_end, in the member's time zone.
  return (case when t < p.quiet_end then loc::date + p.quiet_end else (loc::date + 1) + p.quiet_end end) at time zone z;
end $$;

-- Every new in-app notification for someone with pings on, at a level they chose, also queues a phone ping.
-- Never lets a ping problem break the action that created the notification.
create or replace function public.trg_notification_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lvl text; mine text; urg boolean;
begin
  if not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then return new; end if;
  lvl := public.push_level_of(new.kind);
  mine := coalesce((select level from public.push_prefs where user_id = new.user_id), 'urgent');
  if not (lvl = 'urgent' or (lvl = 'work' and mine in ('work', 'all')) or mine = 'all') then return new; end if;
  urg := lvl = 'urgent';
  insert into public.push_outbox (user_id, notification_id, kind, title, link, urgent, send_after)
    values (new.user_id, new.id, new.kind, left(new.title, 240), new.link, urg, public.push_send_after(new.user_id, urg, now()));
  return new;
exception when others then
  raise warning 'push enqueue failed for notification %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger notification_push after insert on public.notifications for each row execute function public.trg_notification_push();

-- Only real push services (blocks the worker from being pointed at arbitrary URLs).
create or replace function public.push_endpoint_ok(p_endpoint text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[A-Za-z0-9._~:/?#@!$&''()*+,;=%-]+$'
    and length(p_endpoint) between 20 and 1000, false) $$;

-- ---------- member side (signed-in people, their own rows only) ----------
create or replace function public.push_subscribe(p_endpoint text, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.push_endpoint_ok(p_endpoint) then raise exception 'This browser''s push service isn''t supported'; end if;
  -- A browser belongs to whoever is signed in on it now: re-registering moves the device to this account.
  insert into public.push_subscriptions (user_id, endpoint, device_label)
    values (auth.uid(), p_endpoint, nullif(left(trim(coalesce(p_label, '')), 80), ''))
    on conflict (endpoint) do update set user_id = excluded.user_id, device_label = excluded.device_label, failures = 0, created_at = now();
  insert into public.push_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  -- At most 10 devices per person: the oldest drop off.
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where user_id = auth.uid() order by created_at desc offset 10);
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from public.push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint;
end $$;

create or replace function public.my_push_prefs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.push_prefs;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into p from public.push_prefs where user_id = auth.uid();
  return jsonb_build_object(
    'level', coalesce(p.level, 'urgent'), 'quiet_on', coalesce(p.quiet_on, true),
    'quiet_start', to_char(coalesce(p.quiet_start, '22:00'::time), 'HH24:MI'), 'quiet_end', to_char(coalesce(p.quiet_end, '07:00'::time), 'HH24:MI'),
    'urgent_in_quiet', coalesce(p.urgent_in_quiet, true), 'tz', coalesce(p.tz, 'America/New_York'),
    'devices', (select count(*) from public.push_subscriptions where user_id = auth.uid()),
    'service_on', coalesce((select value from public.pilot_settings where key = 'push_provider'), 'none') <> 'none');
end $$;

create or replace function public.set_my_push_prefs(p_level text, p_quiet_on boolean, p_quiet_start text, p_quiet_end text,
  p_urgent_in_quiet boolean, p_tz text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_level not in ('urgent', 'work', 'all') then raise exception 'Choose which notifications should ping'; end if;
  if coalesce(p_quiet_start, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(p_quiet_end, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Enter quiet hours as HH:MM'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then raise exception 'Unknown time zone'; end if;
  insert into public.push_prefs as pp (user_id, level, quiet_on, quiet_start, quiet_end, urgent_in_quiet, tz, updated_at)
    values (auth.uid(), p_level, coalesce(p_quiet_on, true), p_quiet_start::time, p_quiet_end::time, coalesce(p_urgent_in_quiet, true), p_tz, now())
    on conflict (user_id) do update set level = excluded.level, quiet_on = excluded.quiet_on, quiet_start = excluded.quiet_start,
      quiet_end = excluded.quiet_end, urgent_in_quiet = excluded.urgent_in_quiet, tz = excluded.tz, updated_at = now();
end $$;

-- "Send me a test ping": goes out now, whatever the quiet hours. At most 3 in 10 minutes.
create or replace function public.push_test() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = auth.uid()) then raise exception 'Turn on phone alerts on this device first'; end if;
  if (select count(*) from public.push_outbox where user_id = auth.uid() and kind = 'push_test' and created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'Wait a few minutes before sending another test'; end if;
  insert into public.push_outbox (user_id, kind, title, link, urgent) values (auth.uid(), 'push_test', 'Test ping: phone alerts are working.', '/settings', true);
end $$;

-- Called by the service worker (through GET /api/push) when a push arrives: this person's waiting pings, at most 5,
-- from the last 2 hours, each shown once. Links are app paths only.
create or replace function public.push_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  with picked as (
    select id from public.push_outbox
      where user_id = auth.uid() and status = 'sent' and shown_at is null and sent_at > now() - interval '2 hours'
      order by urgent desc, id desc limit 5 for update skip locked),
  done as (
    update public.push_outbox o set shown_at = now() from picked where o.id = picked.id
      returning o.id, o.kind, o.title, o.urgent, case when o.link ~ '^/[^/\\]' or o.link = '/' then o.link else '/notifications' end as link)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'urgent', urgent, 'link', link) order by urgent desc, id desc), '[]'::jsonb)
    into out from done;
  return out;
end $$;

-- ---------- worker side (service role only, called by the send-push Edge Function) ----------
-- Claims due pings, grouped per person, with that person's devices. One push per device wakes it for all of them.
create or replace function public.push_claim(p_limit int default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  update public.push_outbox set status = 'queued', locked_at = null
    where status = 'sending' and locked_at < now() - interval '10 minutes';
  with due as (
    select id from public.push_outbox where status = 'queued' and send_after <= now()
      order by urgent desc, id limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked),
  claimed as (
    update public.push_outbox o set status = 'sending', locked_at = now(), attempts = o.attempts + 1
      from due where o.id = due.id returning o.id, o.user_id, o.urgent),
  per_user as (
    select c.user_id, array_agg(c.id order by c.id) ids, bool_or(c.urgent) urgent from claimed c group by c.user_id)
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'ids', to_jsonb(u.ids), 'urgent', u.urgent,
      'devices', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint))
                           from public.push_subscriptions s where s.user_id = u.user_id), '[]'::jsonb))), '[]'::jsonb)
    into out from per_user u;
  return out;
end $$;

-- Result for one person's claimed pings: delivered to at least one device, retry later (up to 5 tries), or give up.
create or replace function public.push_mark(p_ids bigint[], p_ok boolean, p_error text default null, p_permanent boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ok then
    update public.push_outbox set status = 'sent', sent_at = now(), locked_at = null, last_error = null where id = any(p_ids) and status = 'sending';
  else
    update public.push_outbox set
      status = case when p_permanent or attempts >= 5 then 'failed' else 'queued' end,
      send_after = now() + make_interval(mins => least(60, (2 ^ attempts)::int)),
      locked_at = null, last_error = left(p_error, 500)
      where id = any(p_ids) and status = 'sending';
  end if;
end $$;

-- Result for one device: gone (the browser dropped it) -> removed; repeated failures -> removed after 10.
create or replace function public.push_device_result(p_id uuid, p_ok boolean, p_gone boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_gone then delete from public.push_subscriptions where id = p_id; return; end if;
  if p_ok then update public.push_subscriptions set last_ok_at = now(), failures = 0 where id = p_id;
  else
    update public.push_subscriptions set failures = failures + 1 where id = p_id;
    delete from public.push_subscriptions where id = p_id and failures >= 10;
  end if;
end $$;

-- pg_cron -> Edge Function, only while pings are switched on and something is due. URL and secret live in Vault.
create or replace function public.push_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare u text; s text;
begin
  if coalesce((select value from public.pilot_settings where key = 'push_provider'), 'none') = 'none' then return; end if;
  if not exists (select 1 from public.push_outbox where (status = 'queued' and send_after <= now())
                 or (status = 'sending' and locked_at < now() - interval '10 minutes')) then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_worker_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_worker_secret';
  if u is null or s is null then return; end if;
  perform net.http_post(url := u, headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', s), body := '{}'::jsonb, timeout_milliseconds := 55000);
end $$;

-- Old pings are kept 30 days for troubleshooting, then removed.
create or replace function public.push_prune() returns void
language sql security definer set search_path = '' as $$
  delete from public.push_outbox where created_at < now() - interval '30 days' $$;

-- ---------- grants ----------
revoke execute on function public.push_level_of(text), public.push_send_after(uuid,boolean,timestamptz), public.trg_notification_push(),
  public.push_endpoint_ok(text), public.push_claim(integer), public.push_mark(bigint[],boolean,text,boolean),
  public.push_device_result(uuid,boolean,boolean), public.push_kick(), public.push_prune() from public, anon, authenticated;
grant execute on function public.push_claim(integer), public.push_mark(bigint[],boolean,text,boolean), public.push_device_result(uuid,boolean,boolean) to service_role;
do $$ declare f text; begin
  foreach f in array array['push_subscribe(text,text)', 'push_unsubscribe(text)', 'my_push_prefs()',
    'set_my_push_prefs(text,boolean,text,text,boolean,text)', 'push_test()', 'push_take()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- schedules (no-ops until push_provider is switched on and Vault holds the worker URL and secret) ----------
select cron.schedule('mavs-push-worker', '* * * * *', 'select public.push_kick()');
select cron.schedule('mavs-push-prune', '23 4 * * *', 'select public.push_prune()');
