-- Phase 7: Communications. Audiences with live counts, templates, test sends, scheduling, second-admin approval for large sends,
-- delivery report, consent and unsubscribe. In-app delivery works now; email is recorded as "held" until an email provider (Resend) is connected.
-- Service messages (security, billing, maintenance, account) always go out; marketing messages respect each member's choices.

create table public.rollback_platform_p7 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p7 enable row level security;
revoke all on public.rollback_platform_p7 from anon, authenticated;
insert into public.rollback_platform_p7 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('run_due_admin_jobs');

insert into public.pilot_settings (key, value) values ('email_provider', 'none'), ('comm_approval_threshold', '25') on conflict (key) do nothing;

-- Member choices. Marketing in the app is on until they turn it off; marketing email is off until they opt in.
create table public.comm_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  marketing_in_app boolean not null default true,
  marketing_email boolean not null default false,
  unsub_token text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  email_unsubscribed_at timestamptz,
  updated_at timestamptz not null default now());

create table public.comm_templates (
  id uuid primary key default gen_random_uuid(), name text not null, category text not null default 'marketing' check (category in ('service','marketing')),
  subject text not null, body text, link_url text check (link_url is null or link_url ~* '^(https://|/)'), link_label text,
  channels text[] not null default array['in_app'], archived boolean not null default false,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid);

create table public.comm_messages (
  id uuid primary key default gen_random_uuid(), name text not null,
  category text not null default 'marketing' check (category in ('service','marketing')),
  subject text not null, body text, link_url text check (link_url is null or link_url ~* '^(https://|/)'), link_label text,
  channels text[] not null default array['in_app'] check (cardinality(channels) > 0 and channels <@ array['in_app','email']),
  audience jsonb not null default '{}', template_id uuid references public.comm_templates(id) on delete set null,
  status text not null default 'draft' check (status in ('draft','pending_approval','scheduled','sending','sent','canceled')),
  scheduled_at timestamptz, confirmed_count int, test_sent_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(), updated_by uuid, updated_at timestamptz not null default now(),
  submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz, review_note text, sent_at timestamptz, send_error text);

create table public.comm_deliveries (
  id bigserial primary key, message_id uuid not null references public.comm_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, channel text not null check (channel in ('in_app','email')),
  is_test boolean not null default false,
  status text not null check (status in ('delivered','held','skipped_optout','skipped_no_email')),
  notification_id uuid, created_at timestamptz not null default now(), read_at timestamptz,
  unique (message_id, user_id, channel, is_test));
create index comm_deliveries_user on public.comm_deliveries (user_id, created_at desc);

alter table public.comm_prefs enable row level security;
alter table public.comm_templates enable row level security;
alter table public.comm_messages enable row level security;
alter table public.comm_deliveries enable row level security;
revoke all on public.comm_prefs, public.comm_templates, public.comm_messages, public.comm_deliveries from anon, authenticated;
revoke all on sequence public.comm_deliveries_id_seq from anon, authenticated;

-- Who an audience covers. Always leaves out blocked, suspended, pending and rejected accounts.
-- audience: {"emails": [...]} for specific people, otherwise {"categories": [...], "plans": [...], "markets": [...]} (empty = everyone).
create or replace function public.comm_audience(p jsonb) returns table (user_id uuid, email text, full_name text, category text)
language plpgsql stable security definer set search_path = '' as $$
declare emails text[] := array(select lower(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'emails', '[]')) x where trim(x) <> '');
  cats text[] := array(select jsonb_array_elements_text(coalesce(p -> 'categories', '[]')));
  plans text[] := array(select jsonb_array_elements_text(coalesce(p -> 'plans', '[]')));
  mkts text[] := array(select lower(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'markets', '[]')) x where trim(x) <> '');
begin
  return query
  select u.id, u.email::text, coalesce(nullif(pr.full_name, ''), u.email::text), public.account_category(u.id)
  from auth.users u left join public.profiles pr on pr.id = u.id left join public.account_controls c on c.user_id = u.id
  where not coalesce(c.blocked, false) and (c.suspended_until is null or c.suspended_until < now()) and coalesce(c.approval, 'approved') = 'approved'
    and u.deleted_at is null
    and (cardinality(emails) = 0 or lower(u.email) = any(emails))
    and (cardinality(emails) > 0 or (
      (cardinality(cats) = 0 or public.account_category(u.id) = any(cats))
      and (cardinality(mkts) = 0 or lower(coalesce(pr.city, '')) = any(mkts))
      and (cardinality(plans) = 0 or exists (
        select 1 from public.sandbox_plans sp
        where sp.payer = coalesce((select x.org_id from public.memberships x where x.user_id = u.id order by x.org_id limit 1), u.id)
          and sp.status in ('active','trial') and sp.plan = any(plans))
        or ('none' = any(plans) and not exists (
        select 1 from public.sandbox_plans sp
        where sp.payer = coalesce((select x.org_id from public.memberships x where x.user_id = u.id order by x.org_id limit 1), u.id)
          and sp.status in ('active','trial'))))));
end $$;

-- What a member gets on each channel for a message category.
create or replace function public.comm_reach(p_user uuid, p_email text, p_category text, p_channel text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_channel = 'email' and coalesce(p_email, '') = '' then 'skipped_no_email'
    when p_category = 'service' then case when p_channel = 'email' then 'held' else 'delivered' end
    when p_channel = 'in_app' then case when coalesce((select marketing_in_app from public.comm_prefs where user_id = p_user), true) then 'delivered' else 'skipped_optout' end
    else case when coalesce((select marketing_email and email_unsubscribed_at is null from public.comm_prefs where user_id = p_user), false) then 'held' else 'skipped_optout' end
  end $$;

create or replace function public.comm_is_everyone(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_array_length(coalesce(p -> 'emails', '[]')) = 0 and jsonb_array_length(coalesce(p -> 'categories', '[]')) = 0
     and jsonb_array_length(coalesce(p -> 'plans', '[]')) = 0 and jsonb_array_length(coalesce(p -> 'markets', '[]')) = 0 $$;

-- Live recipient counts for the composer.
create or replace function public.admin_comm_preview(p_audience jsonb, p_category text, p_channels text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.admin_require('communications');
  with a as (select * from public.comm_audience(coalesce(p_audience, '{}'))),
  x as (select a.*, public.comm_reach(a.user_id, a.email, p_category, 'in_app') ia, public.comm_reach(a.user_id, a.email, p_category, 'email') em from a)
  select jsonb_build_object('total', count(*),
    'in_app', count(*) filter (where 'in_app' = any(p_channels) and ia = 'delivered'),
    'email', count(*) filter (where 'email' = any(p_channels) and em = 'held'),
    'opted_out', count(*) filter (where ('in_app' = any(p_channels) and ia = 'skipped_optout') or ('email' = any(p_channels) and em = 'skipped_optout')),
    'everyone', public.comm_is_everyone(coalesce(p_audience, '{}')),
    'needs_approval', count(*) > coalesce((select value::int from public.pilot_settings where key = 'comm_approval_threshold'), 25) or public.comm_is_everyone(coalesce(p_audience, '{}')),
    'by_category', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from x group by category) z), '{}'),
    'sample', coalesce((select jsonb_agg(full_name) from (select full_name from x order by full_name limit 8) s), '[]'),
    'unknown_emails', (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements_text(coalesce(p_audience -> 'emails', '[]')) e
        where trim(e) <> '' and not exists (select 1 from auth.users u where lower(u.email) = lower(trim(e)))))
  into r from x;
  return r;
end $$;

create or replace function public.comm_check(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(p ->> 'subject', ''))) < 2 then raise exception 'Give it a subject'; end if;
  if coalesce(p ->> 'category', '') not in ('service','marketing') then raise exception 'Pick service or marketing'; end if;
  if coalesce(trim(p ->> 'link_url'), '') <> '' and (p ->> 'link_url') !~* '^(https://|/)' then raise exception 'Links must start with https:// or /'; end if;
  if jsonb_array_length(coalesce(p -> 'channels', '[]')) = 0 then raise exception 'Pick at least one channel'; end if;
end $$;

-- Save a draft (only drafts can be edited; anything that changes clears the test-send check).
create or replace function public.admin_comm_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; m public.comm_messages; ch text[] := array(select jsonb_array_elements_text(coalesce(p -> 'channels', '["in_app"]')));
begin
  perform public.admin_require('communications');
  perform public.comm_check(p);
  if not ch <@ array['in_app','email'] then raise exception 'Unknown channel'; end if;
  if (p ->> 'scheduled_at') is not null and (p ->> 'scheduled_at') <> '' and (p ->> 'scheduled_at')::timestamptz < now() - interval '5 minutes' then
    raise exception 'The send time is in the past'; end if;
  if v is null then
    insert into public.comm_messages (name, subject, created_by) values ('x', 'x', auth.uid()) returning id into v;
  else
    select * into m from public.comm_messages where id = v for update;
    if not found then raise exception 'Message not found'; end if;
    if m.status <> 'draft' then raise exception 'Only drafts can be edited. Cancel it or make a copy.'; end if;
  end if;
  update public.comm_messages set
    name = coalesce(nullif(trim(p ->> 'name'), ''), left(trim(p ->> 'subject'), 80)), category = p ->> 'category',
    subject = left(trim(p ->> 'subject'), 160), body = left(coalesce(p ->> 'body', ''), 20000),
    link_url = nullif(trim(coalesce(p ->> 'link_url', '')), ''), link_label = nullif(left(trim(coalesce(p ->> 'link_label', '')), 40), ''),
    channels = ch, audience = coalesce(p -> 'audience', '{}'), template_id = nullif(p ->> 'template_id', '')::uuid,
    scheduled_at = nullif(p ->> 'scheduled_at', '')::timestamptz, test_sent_at = null, updated_by = auth.uid(), updated_at = now()
  where id = v;
  return v;
end $$;

-- Send this message only to me (in-app; email recorded as held). Required after the last edit before it can be sent.
create or replace function public.admin_comm_test(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages; d bigint; nid uuid; ch text; em text;
begin
  perform public.admin_require('communications');
  select * into m from public.comm_messages where id = p_id for update;
  if not found then raise exception 'Message not found'; end if;
  if m.status <> 'draft' then raise exception 'Tests are for drafts'; end if;
  select email into em from auth.users where id = auth.uid();
  delete from public.comm_deliveries where message_id = p_id and user_id = auth.uid() and is_test;
  foreach ch in array m.channels loop
    insert into public.comm_deliveries (message_id, user_id, channel, is_test, status)
    values (p_id, auth.uid(), ch, true, case when ch = 'email' then case when coalesce(em, '') = '' then 'skipped_no_email' else 'held' end else 'delivered' end) returning id into d;
    if ch = 'in_app' then
      insert into public.notifications (user_id, kind, title, link) values (auth.uid(), 'message', '[Test] ' || m.subject, '/messages/' || d) returning id into nid;
      update public.comm_deliveries set notification_id = nid where id = d;
    end if;
  end loop;
  update public.comm_messages set test_sent_at = now() where id = p_id;
end $$;

-- Deliver a message once (status scheduled -> sending is the run-once guard).
create or replace function public.comm_send(p_id uuid) returns int language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages; r record; ch text; st text; d bigint; nid uuid; n int := 0;
begin
  update public.comm_messages set status = 'sending' where id = p_id and status = 'scheduled' and coalesce(scheduled_at, now()) <= now() returning * into m;
  if not found then return 0; end if;
  for r in select * from public.comm_audience(m.audience) loop
    foreach ch in array m.channels loop
      st := public.comm_reach(r.user_id, r.email, m.category, ch);
      insert into public.comm_deliveries (message_id, user_id, channel, status) values (p_id, r.user_id, ch, st)
      on conflict (message_id, user_id, channel, is_test) do nothing returning id into d;
      if d is not null and ch = 'in_app' and st = 'delivered' then
        insert into public.notifications (user_id, kind, title, link) values (r.user_id, 'message', m.subject, '/messages/' || d) returning id into nid;
        update public.comm_deliveries set notification_id = nid where id = d;
        n := n + 1;
      end if;
      d := null;
    end loop;
  end loop;
  update public.comm_messages set status = 'sent', sent_at = now() where id = p_id;
  return n;
end $$;

-- Send (or schedule). The admin types the recipient count. Large sends, or sends to every member, wait for a second admin.
create or replace function public.admin_comm_submit(p_id uuid, p_confirm int) returns text language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages; total int; th int := coalesce((select value::int from public.pilot_settings where key = 'comm_approval_threshold'), 25);
begin
  perform public.admin_require_fresh('communications');
  select * into m from public.comm_messages where id = p_id for update;
  if not found then raise exception 'Message not found'; end if;
  if m.status <> 'draft' then raise exception 'Already submitted'; end if;
  if m.test_sent_at is null then raise exception 'Send yourself a test first (required after every edit)'; end if;
  select count(*) into total from public.comm_audience(m.audience);
  if total = 0 then raise exception 'Nobody matches this audience'; end if;
  if p_confirm is distinct from total then raise exception 'Type the number of recipients (%) to confirm', total; end if;
  if m.scheduled_at is not null and m.scheduled_at < now() - interval '5 minutes' then raise exception 'The send time is in the past. Edit the draft.'; end if;
  perform set_config('mavs.reason', 'Message: ' || m.subject, true);
  if total > th or public.comm_is_everyone(m.audience) then
    update public.comm_messages set status = 'pending_approval', confirmed_count = total, submitted_by = auth.uid(), submitted_at = now() where id = p_id;
    perform public.security_alert('comm_review', auth.uid(), (select email from auth.users where id = auth.uid()),
      'Message waiting for a second admin: "' || m.subject || '" to ' || total || ' members');
    return 'pending_approval';
  end if;
  update public.comm_messages set status = 'scheduled', confirmed_count = total, submitted_by = auth.uid(), submitted_at = now() where id = p_id;
  if coalesce(m.scheduled_at, now()) <= now() then perform public.comm_send(p_id); return 'sent'; end if;
  return 'scheduled';
end $$;

create or replace function public.admin_comm_review(p_id uuid, p_approve boolean, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages;
begin
  perform public.admin_require_fresh('communications');
  select * into m from public.comm_messages where id = p_id for update;
  if not found or m.status <> 'pending_approval' then raise exception 'Nothing waiting for approval'; end if;
  if auth.uid() in (m.submitted_by, m.created_by, m.updated_by) then raise exception 'A different administrator has to approve this send'; end if;
  perform set_config('mavs.reason', coalesce(p_note, ''), true);
  if not coalesce(p_approve, false) then
    update public.comm_messages set status = 'draft', review_note = p_note, approved_by = null, test_sent_at = null where id = p_id;
    return 'returned';
  end if;
  update public.comm_messages set status = 'scheduled', approved_by = auth.uid(), approved_at = now(), review_note = p_note where id = p_id;
  if coalesce(m.scheduled_at, now()) <= now() then perform public.comm_send(p_id); return 'sent'; end if;
  return 'scheduled';
end $$;

create or replace function public.admin_comm_cancel(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  update public.comm_messages set status = 'canceled', updated_by = auth.uid(), updated_at = now() where id = p_id and status in ('draft','pending_approval','scheduled');
  if not found then raise exception 'Only unsent messages can be canceled'; end if;
end $$;

create or replace function public.admin_comm_copy(p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform public.admin_require('communications');
  insert into public.comm_messages (name, category, subject, body, link_url, link_label, channels, audience, template_id, created_by, updated_by)
  select 'Copy of ' || name, category, subject, body, link_url, link_label, channels, audience, template_id, auth.uid(), auth.uid() from public.comm_messages where id = p_id
  returning id into v;
  if v is null then raise exception 'Message not found'; end if;
  return v;
end $$;

create or replace function public.admin_comm_template_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require('communications');
  perform public.comm_check(p);
  if length(trim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Name the template'; end if;
  if v is null then insert into public.comm_templates (name, subject, created_by) values ('x', 'x', auth.uid()) returning id into v; end if;
  update public.comm_templates set name = left(trim(p ->> 'name'), 80), category = p ->> 'category', subject = left(trim(p ->> 'subject'), 160),
    body = left(coalesce(p ->> 'body', ''), 20000), link_url = nullif(trim(coalesce(p ->> 'link_url', '')), ''),
    link_label = nullif(left(trim(coalesce(p ->> 'link_label', '')), 40), ''),
    channels = array(select jsonb_array_elements_text(coalesce(p -> 'channels', '["in_app"]'))),
    archived = coalesce((p ->> 'archived')::boolean, false), updated_at = now(), updated_by = auth.uid()
  where id = v;
  if not found then raise exception 'Template not found'; end if;
  return v;
end $$;

create or replace function public.comm_stats(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('people', count(distinct user_id),
    'in_app', count(*) filter (where channel = 'in_app' and status = 'delivered'), 'read', count(*) filter (where channel = 'in_app' and read_at is not null),
    'email_held', count(*) filter (where channel = 'email' and status = 'held'),
    'skipped_optout', count(*) filter (where status = 'skipped_optout'), 'skipped_no_email', count(*) filter (where status = 'skipped_no_email'))
  from public.comm_deliveries where message_id = p_id and not is_test $$;

create or replace function public.admin_comms() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return jsonb_build_object(
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'subject', m.subject, 'category', m.category, 'channels', m.channels,
        'status', m.status, 'scheduled_at', m.scheduled_at, 'sent_at', m.sent_at, 'updated_at', m.updated_at, 'confirmed_count', m.confirmed_count,
        'by', (select email from auth.users where id = m.created_by), 'stats', case when m.status in ('sent','sending') then public.comm_stats(m.id) end)
      order by coalesce(m.sent_at, m.updated_at) desc) from public.comm_messages m), '[]'),
    'templates', coalesce((select jsonb_agg(to_jsonb(t) order by t.archived, t.name) from public.comm_templates t), '[]'),
    'threshold', coalesce((select value::int from public.pilot_settings where key = 'comm_approval_threshold'), 25),
    'email_provider', coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none'),
    'opted_out', jsonb_build_object('in_app', (select count(*) from public.comm_prefs where not marketing_in_app),
      'email_in', (select count(*) from public.comm_prefs where marketing_email and email_unsubscribed_at is null)));
end $$;

create or replace function public.admin_comm_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return (select to_jsonb(m) || jsonb_build_object('me', auth.uid(),
      'created_by_email', (select email from auth.users where id = m.created_by), 'submitted_by_email', (select email from auth.users where id = m.submitted_by),
      'approved_by_email', (select email from auth.users where id = m.approved_by),
      'stats', public.comm_stats(m.id),
      'recipients', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), u.email), 'email', u.email, 'channel', d.channel,
          'status', d.status, 'read_at', d.read_at, 'at', d.created_at) order by coalesce(p.full_name, u.email), d.channel)
        from public.comm_deliveries d join auth.users u on u.id = d.user_id left join public.profiles p on p.id = d.user_id
        where d.message_id = m.id and not d.is_test), '[]'))
    from public.comm_messages m where m.id = p_id);
end $$;

-- Member side: inbox, one message (marks it read), preferences, unsubscribe.
create or replace function public.my_messages() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'subject', case when d.is_test then '[Test] ' else '' end || m.subject, 'category', m.category,
      'at', d.created_at, 'read', d.read_at is not null) order by d.created_at desc), '[]')
  from public.comm_deliveries d join public.comm_messages m on m.id = d.message_id
  where d.user_id = auth.uid() and d.channel = 'in_app' and d.status = 'delivered' $$;

create or replace function public.my_message(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.comm_deliveries; r jsonb; v_first text;
begin
  select * into d from public.comm_deliveries where id = p_id and user_id = auth.uid() and channel = 'in_app' and status = 'delivered';
  if not found then return null; end if;
  if d.read_at is null then
    update public.comm_deliveries set read_at = now() where id = p_id;
    update public.notifications set read_at = coalesce(read_at, now()) where id = d.notification_id and user_id = auth.uid();
  end if;
  v_first := split_part(coalesce(nullif((select full_name from public.profiles where id = auth.uid()), ''), 'there'), ' ', 1);
  select jsonb_build_object('id', d.id, 'subject', case when d.is_test then '[Test] ' else '' end || m.subject, 'category', m.category,
      'body', replace(coalesce(m.body, ''), '{{first_name}}', v_first), 'link_url', m.link_url, 'link_label', m.link_label, 'at', d.created_at)
    into r from public.comm_messages m where m.id = d.message_id;
  return r;
end $$;

create or replace function public.my_comm_prefs() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return (select jsonb_build_object('marketing_in_app', marketing_in_app, 'marketing_email', marketing_email and email_unsubscribed_at is null)
    from public.comm_prefs where user_id = auth.uid());
end $$;

create or replace function public.set_comm_prefs(p_in_app boolean, p_email boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.comm_prefs set marketing_in_app = coalesce(p_in_app, true), marketing_email = coalesce(p_email, false),
    email_unsubscribed_at = case when coalesce(p_email, false) then null else email_unsubscribed_at end, updated_at = now()
  where user_id = auth.uid();
end $$;

-- One-click unsubscribe from marketing email (link in every marketing email once email is connected). Works signed out.
create or replace function public.comm_unsubscribe(p_token text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(length(p_token), 0) <> 64 then return 'invalid'; end if;
  update public.comm_prefs set marketing_email = false, email_unsubscribed_at = coalesce(email_unsubscribed_at, now()), updated_at = now() where unsub_token = p_token;
  return case when found then 'ok' else 'invalid' end;
end $$;

-- Scheduled sends go out with the every-15-minutes admin job.
create or replace function public.run_due_comms() returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.comm_messages where status = 'scheduled' and scheduled_at <= now() order by scheduled_at loop
    begin perform public.comm_send(r.id);
    exception when others then update public.comm_messages set status = 'draft', send_error = left(sqlerrm, 300), test_sent_at = null where id = r.id;
    end;
  end loop;
end $$;

do $$ declare d text; begin
  select pg_get_functiondef('public.run_due_admin_jobs()'::regprocedure) into d;
  if position('run_due_comms' in d) = 0 then
    d := regexp_replace(d, 'end \$function\$\s*$', '  perform public.run_due_comms();' || chr(10) || 'end $function$');
    if position('run_due_comms' in d) = 0 then raise exception 'could not patch run_due_admin_jobs'; end if;
    execute d;
  end if;
end $$;

do $$ declare t text; begin
  foreach t in array array['comm_templates','comm_messages'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;

revoke execute on function public.comm_audience(jsonb), public.comm_reach(uuid,text,text,text), public.comm_send(uuid), public.run_due_comms(),
  public.comm_stats(uuid), public.comm_check(jsonb), public.comm_is_everyone(jsonb) from public, anon, authenticated;
grant execute on function public.comm_unsubscribe(text) to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['admin_comm_preview(jsonb,text,text[])','admin_comm_save(uuid,jsonb)','admin_comm_test(uuid)','admin_comm_submit(uuid,integer)',
    'admin_comm_review(uuid,boolean,text)','admin_comm_cancel(uuid)','admin_comm_copy(uuid)','admin_comm_template_save(uuid,jsonb)','admin_comms()',
    'admin_comm_get(uuid)','my_messages()','my_message(bigint)','my_comm_prefs()','set_comm_prefs(boolean,boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
