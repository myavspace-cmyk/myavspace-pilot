-- Stand-ins for the Supabase schema this migration touches. Local check only (throwaway database).
set check_function_bodies = off;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth; create schema extensions;
create extension pgcrypto schema extensions;
create table auth.users (id uuid primary key, email text, deleted_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.orgs (id uuid primary key, name text);
create table public.profiles (id uuid primary key, full_name text);
create table public.members (org_id uuid, user_id uuid, inhouse_tech boolean default false);
create table public.events (id uuid primary key, name text, start_date date, end_date date, planner_org uuid, production_org uuid);
create table public.invoices (id uuid primary key, event_id uuid, number text, kind text, lines jsonb, subtotal numeric, tax_rate numeric, total numeric,
  due_date date, notes text, status text, sent_at timestamptz, created_at timestamptz default now(), paid_at timestamptz, paid_note text);
create table public.labor_invoices (id uuid primary key, number text, event_id uuid, labor_org uuid, production_org uuid, lines jsonb, total numeric, notes text,
  due_date date, status text, created_at timestamptz default now(), paid_at timestamptz, paid_note text);
create table public.crew_invoices (id uuid primary key, number text, user_id uuid, labor_org uuid, lines jsonb, total numeric, notes text, status text,
  created_at timestamptz default now(), paid_at timestamptz, paid_note text);
create table public.account_controls (user_id uuid primary key, blocked boolean default false, suspended_until timestamptz, approval text);
create function public.is_member(p_org uuid) returns boolean language sql stable as $$ select exists (select 1 from public.members where org_id = p_org and user_id = auth.uid()) $$;
create function public.is_inhouse_tech(p_org uuid) returns boolean language sql stable as $$ select exists (select 1 from public.members where org_id = p_org and user_id = auth.uid() and inhouse_tech) $$;
create function public.event_role(p_event uuid) returns text language sql stable as $$
  select case when public.is_member(e.production_org) then 'production' when public.is_member(e.planner_org) then 'planner' end from public.events e where e.id = p_event $$;
create table public.pilot_settings (key text primary key, value text);
create table public.email_types (key text primary key, label text not null, description text,
  category text not null check (category in ('security','service','transaction','reminder','announcement')), recipients text, kinds text[] not null default '{}',
  managed_by text not null default 'app', enabled boolean not null default true, subject text not null, body text not null check (length(body) <= 4000),
  button_label text not null default 'Open in MyAVSpace' check (length(button_label) between 2 and 40), sort int not null default 100, updated_at timestamptz default now(), updated_by uuid,
  constraint email_types_essential_on check (enabled or category in ('reminder','announcement')));
create table public.email_outbox (id bigserial primary key, idem_key text not null unique, type_key text not null references public.email_types(key), user_id uuid, to_email text not null,
  event_id uuid, notification_id uuid, comm_delivery_id bigint, vars jsonb not null default '{}', subject text, status text not null default 'queued', skip_reason text,
  attempts int not null default 0, next_attempt_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '3 days', locked_at timestamptz,
  provider_id text, last_error text, retried_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.comm_messages (id bigint primary key, subject text, body text, link_label text, link_url text);
create table public.comm_deliveries (id bigint primary key, message_id bigint);
create table public.comm_prefs (user_id uuid primary key, unsub_token text);
create function public.email_allowed(p_user uuid, p_category text) returns boolean language sql stable as $$ select true $$;
create or replace function public.email_enqueue(p_type text, p_user uuid, p_key text, p_vars jsonb default '{}', p_event uuid default null,
  p_notification uuid default null, p_delivery bigint default null, p_to text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.email_types; em text; st text := 'queued'; why text; c public.account_controls;
begin
  select * into t from public.email_types where key = p_type and managed_by = 'app';
  if not found or coalesce(p_key, '') = '' then return; end if;
  if p_user is not null then
    select email into em from auth.users where id = p_user and deleted_at is null;
    select * into c from public.account_controls where user_id = p_user;
  else
    em := lower(trim(p_to));
  end if;
  if coalesce(em, '') = '' then st := 'skipped'; why := 'No email address';
  elsif coalesce(c.blocked, false) or c.suspended_until > now() or c.approval = 'rejected' then st := 'skipped'; why := 'Account is blocked, suspended or rejected';
  elsif not t.enabled then st := 'skipped'; why := 'This email type is turned off';
  elsif p_user is not null and not public.email_allowed(p_user, t.category) then st := 'skipped'; why := 'Member turned this email off';
  end if;
  insert into public.email_outbox (idem_key, type_key, user_id, to_email, event_id, notification_id, comm_delivery_id, vars, status, skip_reason, expires_at)
  values (p_key, p_type, p_user, coalesce(em, ''), p_event, p_notification, p_delivery, coalesce(p_vars, '{}'), st, why,
    now() + case t.category when 'announcement' then interval '14 days' when 'service' then interval '7 days' when 'reminder' then interval '20 hours' else interval '3 days' end)
  on conflict (idem_key) do nothing;
end $$;
create or replace function public.email_fill(p_text text, p_vars jsonb, p_first text, p_settings jsonb) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(p_text, ''),
    '{{title}}', coalesce(p_vars ->> 'title', '')), '{{first_name}}', coalesce(p_first, 'there')),
    '{{platform}}', coalesce(nullif(p_settings ->> 'platform_name', ''), 'MyAVSpace')),
    '{{inviter}}', coalesce(p_vars ->> 'inviter', 'A company')), '{{org}}', coalesce(p_vars ->> 'org', 'their company')) $$;
create or replace function public.email_claim(p_limit int default 20, p_caps text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare held int := 0; addr boolean; r public.email_outbox; t public.email_types; m public.comm_messages; out jsonb := '[]'; s jsonb; first text; tok text; subj text; body text; btn text; lnk text;
begin
  if coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none') = 'none' then return out; end if;
  -- Held Marketing emails don't expire: they wait for an admin to resume them (or decide not to send them).
  update public.email_outbox set status = 'skipped', skip_reason = 'Expired before it could be sent', updated_at = now()
    where status = 'queued' and expires_at < now() and skip_reason is distinct from public.email_hold_reason();
  -- A worker that died mid-send: try again with the same idempotency key (the provider drops the repeat if the first one went out).
  update public.email_outbox set status = 'queued', locked_at = null, updated_at = now() where status = 'sending' and locked_at < now() - interval '10 minutes';
  select jsonb_object_agg(key, value) into s from public.pilot_settings where key in ('platform_name','mailing_address','support_email','website_url');
  -- Send-time postal address check for every Marketing email (scheduled campaigns included). Read once, together with the
  -- footer settings, so an email is only claimed with the same address its footer will show.
  addr := coalesce(trim(s ->> 'mailing_address'), '') <> '';
  if not addr then
    with h as (
      update public.email_outbox o set next_attempt_at = 'infinity', skip_reason = public.email_hold_reason(), updated_at = now()
      from public.email_types et
      where et.key = o.type_key and et.category = 'announcement' and o.status = 'queued' and o.next_attempt_at <= now()
        and not coalesce((o.vars ->> 'is_test')::boolean, false)
      returning 1)
    select count(*) into held from h;
  end if;
  -- P1: a designed newsletter is handed only to a worker that says it can render it ('marketing_design_v1').
  -- Anything else (an older worker, or one rolled back) leaves it queued and still gets every other email.
  for r in select * from public.email_outbox o where o.status = 'queued' and o.next_attempt_at <= now()
        and (coalesce(p_caps, '{}') @> array['marketing_design_v1'] or o.comm_delivery_id is null or not exists (
          select 1 from public.comm_deliveries d join public.comm_messages m3 on m3.id = d.message_id
          where d.id = o.comm_delivery_id and public.comm_is_design(m3.body)))
      order by o.id
      limit least(greatest(coalesce(p_limit, 20), 1), 100) for update skip locked loop
    select * into t from public.email_types where key = r.type_key;
    if not t.enabled or (r.user_id is not null and not public.email_allowed(r.user_id, t.category)) then
      update public.email_outbox set status = 'skipped', updated_at = now(),
        skip_reason = case when not t.enabled then 'This email type is turned off' else 'Member turned this email off' end where id = r.id;
      continue;
    end if;
    -- Same rule for a row that became due while this claim was running.
    if not addr and t.category = 'announcement' and not coalesce((r.vars ->> 'is_test')::boolean, false) then
      update public.email_outbox set next_attempt_at = 'infinity', skip_reason = public.email_hold_reason(), updated_at = now() where id = r.id;
      held := held + 1; continue;
    end if;
    first := split_part(coalesce(nullif((select full_name from public.profiles where id = r.user_id), ''), 'there'), ' ', 1);
    tok := null;
    if t.category in ('reminder','announcement') and r.user_id is not null then
      insert into public.comm_prefs (user_id) values (r.user_id) on conflict (user_id) do nothing;
      select unsub_token into tok from public.comm_prefs where user_id = r.user_id;
    end if;
    if r.comm_delivery_id is not null then
      select m2.* into m from public.comm_deliveries d join public.comm_messages m2 on m2.id = d.message_id where d.id = r.comm_delivery_id;
      if m.id is null then
        update public.email_outbox set status = 'skipped', skip_reason = 'Message no longer exists', updated_at = now() where id = r.id; continue;
      end if;
      subj := case when coalesce((r.vars ->> 'is_test')::boolean, false) then '[Test] ' else '' end || m.subject;
      body := replace(coalesce(m.body, ''), '{{first_name}}', first);
      btn := coalesce(m.link_label, 'Open MyAVSpace'); lnk := coalesce(m.link_url, '/messages');
    else
      subj := public.email_fill(t.subject, r.vars, first, s); body := public.email_fill(t.body, r.vars, first, s);
      btn := t.button_label; lnk := coalesce(r.vars ->> 'link', '/notifications');
    end if;
    update public.email_outbox set status = 'sending', locked_at = now(), attempts = attempts + 1, subject = left(subj, 200), updated_at = now() where id = r.id;
    out := out || jsonb_build_array(jsonb_build_object('id', r.id, 'key', r.idem_key, 'to', r.to_email, 'type', r.type_key, 'category', t.category,
      'subject', subj, 'body', body, 'button', btn, 'link', lnk, 'unsub_token', tok,
      'unsub_cat', case t.category when 'reminder' then 'reminders' when 'announcement' then 'announcements' end, 'settings', coalesce(s, '{}')));
  end loop;
  if held > 0 then
    perform public.security_alert('marketing_email_held', null, null, held || ' Marketing email(s) held because the mailing address is missing. '
      || 'Add it in Admin → Settings, then resume them in Admin → Email.');
  end if;
  return out;
end $$;
