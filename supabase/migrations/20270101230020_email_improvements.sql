-- Email improvements (Jan 1, 2027), on top of Phase 11 email and the later marketing / invoice / test-account work:
--   1. Delivery tracking: Resend webhook events (email-events Edge Function -> email_event) record delivered / delayed / bounced /
--      spam complaint / failed on each email, and hard bounces, complaints and Resend suppressions go on a do-not-email list
--      (email_suppressions) that the queue checks before sending. Admins can see and lift entries (soft: removed_at).
--   2. Faster sending: queuing a due email pokes the worker at once (debounced to one call per 3 seconds) instead of waiting
--      for the every-minute job.
--   3. Daily summary: members can get FYI updates (crew replies, hours, applications, class sign-ups...) in one email a day.
--      Offers, schedule changes, cancellations, invoices and other time-sensitive emails still go right away.
--   4. More email types: job and gig applications and decisions, class sign-ups and cancellations, join requests, new sign-ups.
--   5. Per-type reminder choices (comm_prefs.email_off) next to the existing all-reminders switch.
--   6. Security Center alert when 3+ emails fail or bounce within an hour.
-- Functions other people changed since Phase 11 (email_claim, admin_email_overview) are patched in place with checked text
-- replacements, so their work is kept; originals are saved in rollback_platform_p12.

create table if not exists public.rollback_platform_p12 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p12 enable row level security;
revoke all on public.rollback_platform_p12 from anon, authenticated;
insert into public.rollback_platform_p12 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('email_claim','email_enqueue','email_mark','email_fill','admin_email_overview',
  'admin_email_log','admin_email_type_save','my_comm_prefs','set_message_prefs')
on conflict (name) do nothing;

-- ---------- columns and tables ----------
alter table public.email_outbox
  add column if not exists delivery text check (delivery in ('delivered','delayed','bounced','complained','failed','suppressed')),
  add column if not exists delivery_at timestamptz,
  add column if not exists delivery_detail text;
create index if not exists email_outbox_provider on public.email_outbox (provider_id) where provider_id is not null;

alter table public.email_types add column if not exists digestible boolean not null default false;

alter table public.comm_prefs
  add column if not exists email_off text[] not null default '{}',
  add column if not exists work_digest boolean not null default false;

create table if not exists public.email_suppressions (
  email text primary key check (email = lower(email)),
  reason text not null check (reason in ('bounced','complained','suppressed','manual')),
  detail text,
  outbox_id bigint,
  created_at timestamptz not null default now(),
  created_by uuid,
  removed_at timestamptz,
  removed_by uuid,
  removed_note text);
alter table public.email_suppressions enable row level security;
revoke all on public.email_suppressions from anon, authenticated;

create table if not exists public.email_events (
  event_id text primary key,
  type text not null,
  provider_id text,
  outbox_id bigint,
  received_at timestamptz not null default now());
alter table public.email_events enable row level security;
revoke all on public.email_events from anon, authenticated;

create table if not exists public.email_worker_state (id int primary key default 1 check (id = 1), last_kick_at timestamptz not null default '-infinity');
insert into public.email_worker_state (id) values (1) on conflict do nothing;
alter table public.email_worker_state enable row level security;
revoke all on public.email_worker_state from anon, authenticated;

-- ---------- email types ----------
update public.email_types set digestible = true where key in ('offer_response','hours','staffing_update');

insert into public.email_types (key, label, category, recipients, kinds, managed_by, subject, body, button_label, sort, description, digestible) values
 ('application_received', 'Applications received', 'transaction', 'The company that posted the job or gig', '{job_app,gig_app}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to review the application.', 'Review application', 61, NULL, true),
 ('application_update', 'Application decisions', 'transaction', 'The person who applied', '{job_status,gig_closed}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace for the details.', 'Open MyAVSpace', 62, NULL, false),
 ('class_signup', 'Class sign-ups', 'transaction', 'The company running the class', '{class_reg}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open classes', 63, NULL, true),
 ('class_canceled', 'Class canceled', 'transaction', 'People registered for the class', '{class}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace for other classes.', 'Open classes', 64, NULL, false),
 ('join_request', 'Join requests and approvals', 'transaction', 'Company admins (someone asked to join) and the person approved', '{signup_join}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open MyAVSpace', 65, NULL, false),
 ('signup_admin', 'New sign-ups (MAVS Admin)', 'transaction', 'MyAVSpace admins who review sign-ups', '{signup_new}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Review sign-ups', 66, NULL, true),
 ('daily_digest', 'Daily summary', 'transaction', 'Members who chose one daily summary for updates', '{}', 'app',
   'Your {{platform}} summary: {{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || 'Here''s what happened since your last summary:' || chr(10) || chr(10) || '{{items}}',
   'Open notifications', 67, 'Sent at 7 AM platform time to members who chose the daily summary. Must keep {{items}} (the list of updates).', false)
on conflict (key) do nothing;

-- ---------- rules ----------
create or replace function public.email_fill(p_text text, p_vars jsonb, p_first text, p_settings jsonb) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(coalesce(p_text, ''),
    '{{title}}', coalesce(p_vars ->> 'title', '')), '{{first_name}}', coalesce(p_first, 'there')),
    '{{platform}}', coalesce(nullif(p_settings ->> 'platform_name', ''), 'MyAVSpace')),
    '{{inviter}}', coalesce(p_vars ->> 'inviter', 'A company')), '{{org}}', coalesce(p_vars ->> 'org', 'their company')),
    '{{amount}}', coalesce(p_vars ->> 'amount', '')), '{{due}}', coalesce(p_vars ->> 'due', '')),
    '{{items}}', coalesce(p_vars ->> 'items', '')) $$;

-- Why an email must not go to this person/address right now (null = fine). Checked when queued and again when sent.
create or replace function public.email_block_reason(p_user uuid, p_type text, p_to text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'On the do-not-email list (' || case s.reason when 'bounced' then 'address bounced' when 'complained' then 'marked as spam'
        when 'suppressed' then 'blocked by the email provider' else 'added by an admin' end || ')'
      from public.email_suppressions s where s.email = lower(trim(coalesce(p_to, ''))) and s.removed_at is null),
    (select 'Member turned this email off' from public.comm_prefs c where p_user is not null and c.user_id = p_user and p_type = any(c.email_off))) $$;

create or replace function public.email_enqueue(p_type text, p_user uuid, p_key text, p_vars jsonb default '{}', p_event uuid default null,
  p_notification uuid default null, p_delivery bigint default null, p_to text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.email_types; em text; st text := 'queued'; why text; c public.account_controls; br text; digest boolean := false;
begin
  select * into t from public.email_types where key = p_type and managed_by = 'app';
  if not found or coalesce(p_key, '') = '' then return; end if;
  if p_user is not null then
    select email into em from auth.users where id = p_user and deleted_at is null;
    select * into c from public.account_controls where user_id = p_user;
  else
    em := lower(trim(p_to));
  end if;
  br := public.email_block_reason(p_user, p_type, em);
  if coalesce(em, '') = '' then st := 'skipped'; why := 'No email address';
  elsif coalesce(c.blocked, false) or c.suspended_until > now() or c.approval = 'rejected' then st := 'skipped'; why := 'Account is blocked, suspended or rejected';
  elsif not t.enabled then st := 'skipped'; why := 'This email type is turned off';
  elsif br is not null then st := 'skipped'; why := br;
  elsif p_user is not null and not public.email_allowed(p_user, t.category) then st := 'skipped'; why := 'Member turned this email off';
  elsif t.digestible and p_user is not null and coalesce((select work_digest from public.comm_prefs where user_id = p_user), false) then
    digest := true; why := 'Waiting for the daily summary';
  end if;
  insert into public.email_outbox (idem_key, type_key, user_id, to_email, event_id, notification_id, comm_delivery_id, vars, status, skip_reason, expires_at, next_attempt_at)
  values (p_key, p_type, p_user, coalesce(em, ''), p_event, p_notification, p_delivery, coalesce(p_vars, '{}'), st, why,
    now() + case when digest then interval '3 days' when t.category = 'announcement' then interval '14 days' when t.category = 'service' then interval '7 days'
      when t.category = 'reminder' then interval '20 hours' else interval '3 days' end,
    case when digest then 'infinity'::timestamptz else now() end)
  on conflict (idem_key) do nothing;
end $$;

-- email_claim (marketing/invoice versions): also skip suppressed addresses and per-type opt-outs at send time.
do $$
declare d text; old_check text; new_check text;
begin
  d := pg_get_functiondef('public.email_claim(integer,text[])'::regprocedure);
  old_check := $x$    if not t.enabled or (r.user_id is not null and not public.email_allowed(r.user_id, t.category)) then
      update public.email_outbox set status = 'skipped', updated_at = now(),
        skip_reason = case when not t.enabled then 'This email type is turned off' else 'Member turned this email off' end where id = r.id;$x$;
  new_check := $x$    br := public.email_block_reason(r.user_id, r.type_key, r.to_email);
    if not t.enabled or br is not null or (r.user_id is not null and not public.email_allowed(r.user_id, t.category)) then
      update public.email_outbox set status = 'skipped', updated_at = now(),
        skip_reason = case when not t.enabled then 'This email type is turned off' when br is not null then br else 'Member turned this email off' end where id = r.id;$x$;
  if position(old_check in d) = 0 or position('declare held int := 0;' in d) = 0 then
    raise exception 'email_claim changed since this migration was written; update the patch';
  end if;
  d := replace(replace(d, old_check, new_check), 'declare held int := 0;', 'declare br text; held int := 0;');
  execute d;
end $$;

create or replace function public.email_failure_check() returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  select count(*) into n from public.email_outbox
    where (status = 'failed' and updated_at > now() - interval '1 hour') or (delivery in ('bounced','failed') and delivery_at > now() - interval '1 hour');
  if n >= 3 and not exists (select 1 from public.security_alerts where kind = 'email_failures' and at > now() - interval '6 hours') then
    perform public.security_alert('email_failures', null, null, n || ' emails failed or bounced in the last hour. Check Admin → Email → Delivery log.');
  end if;
exception when others then
  raise warning 'email failure check: %', sqlerrm;
end $$;

create or replace function public.email_mark(p_id bigint, p_ok boolean, p_provider_id text, p_error text, p_permanent boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d bigint; st text;
begin
  if coalesce(p_ok, false) then
    update public.email_outbox set status = 'sent', sent_at = now(), provider_id = left(p_provider_id, 100), last_error = null, locked_at = null, updated_at = now()
      where id = p_id and status = 'sending' returning comm_delivery_id into d;
    if d is not null then update public.comm_deliveries set status = 'delivered' where id = d and channel = 'email'; end if;
  else
    update public.email_outbox set status = case when coalesce(p_permanent, false) or attempts >= 5 then 'failed' else 'queued' end,
      next_attempt_at = now() + make_interval(mins => least(power(2, attempts)::int, 60)), last_error = left(coalesce(p_error, 'Unknown error'), 500),
      locked_at = null, updated_at = now()
      where id = p_id and status = 'sending' returning status into st;
    if st = 'failed' then perform public.email_failure_check(); end if;
  end if;
end $$;

-- Resend webhook event (called only by the email-events Edge Function with the service role). Idempotent per event id.
create or replace function public.email_event(p_event_id text, p_type text, p_provider_id text, p_to text[], p_detail text, p_bounce_type text) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.email_outbox; kind text; sup text; a text; rank_new int; rank_old int;
begin
  if coalesce(p_event_id, '') = '' or coalesce(p_type, '') = '' then return 'invalid'; end if;
  kind := case p_type when 'email.delivered' then 'delivered' when 'email.delivery_delayed' then 'delayed' when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained' when 'email.failed' then 'failed' when 'email.suppressed' then 'suppressed' end;
  if kind is null then return 'ignored'; end if;
  insert into public.email_events (event_id, type, provider_id) values (left(p_event_id, 200), p_type, left(p_provider_id, 100))
  on conflict (event_id) do nothing;
  if not found then return 'duplicate'; end if;
  if p_provider_id is not null then
    select * into o from public.email_outbox where provider_id = left(p_provider_id, 100) order by id desc limit 1;
  end if;
  -- Never let a later "delivered" or "delayed" hide a bounce or complaint.
  rank_new := case kind when 'delayed' then 1 when 'delivered' then 2 when 'failed' then 3 when 'suppressed' then 3 when 'bounced' then 4 else 5 end;
  if o.id is not null then
    update public.email_events set outbox_id = o.id where event_id = left(p_event_id, 200);
    rank_old := case o.delivery when 'delayed' then 1 when 'delivered' then 2 when 'failed' then 3 when 'suppressed' then 3 when 'bounced' then 4 when 'complained' then 5 else 0 end;
    if rank_new >= rank_old then
      update public.email_outbox set delivery = kind, delivery_at = now(), delivery_detail = left(p_detail, 500), updated_at = now() where id = o.id;
    end if;
  end if;
  -- Do-not-email list: hard bounces, spam complaints and Resend's own suppressions. Temporary bounces are only logged.
  sup := case when kind = 'complained' then 'complained' when kind = 'suppressed' then 'suppressed'
    when kind = 'bounced' and coalesce(lower(p_bounce_type), 'permanent') not in ('temporary','transient') then 'bounced' end;
  if sup is not null then
    foreach a in array case when cardinality(p_to) > 0 then p_to when o.to_email is not null then array[o.to_email] else '{}'::text[] end loop
      a := lower(trim(a));
      if a ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
        insert into public.email_suppressions (email, reason, detail, outbox_id) values (a, sup, left(p_detail, 500), o.id)
        on conflict (email) do update set reason = excluded.reason, detail = excluded.detail, outbox_id = excluded.outbox_id,
          created_at = now(), created_by = null, removed_at = null, removed_by = null, removed_note = null
          where public.email_suppressions.removed_at is not null or excluded.reason = 'complained';
      end if;
    end loop;
    -- A spam complaint also turns off that member's optional email, so lifting the block later doesn't resume them.
    if kind = 'complained' and o.user_id is not null then
      update public.comm_prefs set marketing_email = false, email_unsubscribed_at = coalesce(email_unsubscribed_at, now()),
        email_reminders = false, reminders_unsubscribed_at = coalesce(reminders_unsubscribed_at, now()), updated_at = now()
      where user_id = o.user_id;
    end if;
  end if;
  if kind in ('bounced','failed') then perform public.email_failure_check(); end if;
  return kind;
end $$;

-- ---------- faster sending ----------
-- One worker call per 3 seconds at most; pg_net sends it after the transaction commits (never if it rolls back).
create or replace function public.trg_email_kick_soon() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from new_rows where status = 'queued' and next_attempt_at <= now()) then
    update public.email_worker_state set last_kick_at = now() where id = 1 and last_kick_at < now() - interval '3 seconds';
    if found then perform public.email_kick(); end if;
  end if;
  return null;
exception when others then
  raise warning 'email kick failed: %', sqlerrm;
  return null;
end $$;
create trigger email_kick_soon after insert on public.email_outbox referencing new table as new_rows
  for each statement execute function public.trg_email_kick_soon();

-- ---------- daily summary ----------
create or replace function public.email_digest_send(p_force boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare tz text := coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago');
  u uuid; n int; items text; sent int := 0; day date := public.pilot_today();
begin
  if not coalesce(p_force, false) and extract(hour from now() at time zone tz) <> 7 then return 0; end if;
  for u in select distinct user_id from public.email_outbox
      where status = 'queued' and skip_reason = 'Waiting for the daily summary' and user_id is not null loop
    select count(*) into n from public.email_outbox where user_id = u and status = 'queued' and skip_reason = 'Waiting for the daily summary';
    select string_agg('- [' || translate(coalesce(nullif(x.vars ->> 'title', ''), 'Update'), '[]*_`', '()   ') || '](' ||
        case when coalesce(x.vars ->> 'link', '') ~ '^/[^/\\]' then x.vars ->> 'link' else '/notifications' end || ')', chr(10) order by x.id)
      into items
      from (select id, vars from public.email_outbox where user_id = u and status = 'queued' and skip_reason = 'Waiting for the daily summary' order by id limit 40) x;
    if n > 40 then items := items || chr(10) || '- …and ' || (n - 40) || ' more in the app'; end if;
    perform public.email_enqueue('daily_digest', u, 'digest:' || u || ':' || day,
      jsonb_build_object('title', n || ' update' || case when n = 1 then '' else 's' end, 'items', items, 'link', '/notifications'));
    update public.email_outbox set status = 'skipped', skip_reason = 'Included in the daily summary', updated_at = now()
      where user_id = u and status = 'queued' and skip_reason = 'Waiting for the daily summary';
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- ---------- member choices ----------
create or replace function public.my_comm_prefs() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return (select jsonb_build_object('marketing_in_app', marketing_in_app, 'marketing_email', marketing_email and email_unsubscribed_at is null,
      'email_reminders', email_reminders and reminders_unsubscribed_at is null, 'email_off', to_jsonb(email_off), 'work_digest', work_digest,
      'reminder_types', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label) order by t.sort)
        from public.email_types t where t.category = 'reminder' and t.enabled and t.managed_by = 'app'), '[]'))
    from public.comm_prefs where user_id = auth.uid());
end $$;

-- Which reminder types to skip, and whether FYI updates come as one daily summary. Turning the summary off releases
-- anything waiting for it, so nothing is lost.
create or replace function public.set_email_choices(p_off text[], p_digest boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare keep text[];
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select coalesce(array_agg(k), '{}') into keep from unnest(coalesce(p_off, '{}')) k
    where exists (select 1 from public.email_types t where t.key = k and t.category = 'reminder');
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.comm_prefs set email_off = keep, work_digest = coalesce(p_digest, false), updated_at = now() where user_id = auth.uid();
  if not coalesce(p_digest, false) then
    update public.email_outbox set next_attempt_at = now(), skip_reason = null, updated_at = now()
      where user_id = auth.uid() and status = 'queued' and skip_reason = 'Waiting for the daily summary';
  end if;
end $$;

-- ---------- admin ----------
do $$
declare d text;
begin
  d := pg_get_functiondef('public.admin_email_overview()'::regprocedure);
  if position($x$'last_sent', (select max(sent_at) from public.email_outbox),$x$ in d) = 0 then
    raise exception 'admin_email_overview changed since this migration was written; update the patch';
  end if;
  d := replace(d, $x$'last_sent', (select max(sent_at) from public.email_outbox),$x$,
    $x$'last_sent', (select max(sent_at) from public.email_outbox),
    'suppressed', (select count(*) from public.email_suppressions where removed_at is null),
    'last_event', (select max(received_at) from public.email_events),
    'delivery_7d', coalesce((select jsonb_object_agg(delivery, n) from (select delivery, count(*) n from public.email_outbox where delivery is not null and created_at > now() - interval '7 days' group by delivery) y), '{}'),
    'settings', (select jsonb_object_agg(key, value) from public.pilot_settings where key in ('platform_name','mailing_address','support_email')),$x$);
  d := replace(d, $x$'updated_at', t.updated_at, 'sent_7d',$x$, $x$'updated_at', t.updated_at, 'digestible', t.digestible, 'sent_7d',$x$);
  execute d;
end $$;

create or replace function public.admin_email_log(p_status text, p_type text, p_q text, p_before bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'to', o.to_email, 'name', p.full_name, 'type', o.type_key, 'type_label', t.label,
      'subject', o.subject, 'status', o.status, 'reason', coalesce(o.skip_reason, o.last_error), 'attempts', o.attempts,
      'delivery', o.delivery, 'delivery_at', o.delivery_at, 'delivery_detail', o.delivery_detail,
      'created_at', o.created_at, 'sent_at', o.sent_at, 'updated_at', o.updated_at) order by o.id desc)
    from (select * from public.email_outbox x
      where (coalesce(p_status, '') = ''
          or (p_status in ('queued','sending','sent','failed','skipped') and x.status = p_status)
          or (p_status in ('delivered','delayed','bounced','complained') and x.delivery = p_status))
        and (coalesce(p_type, '') = '' or x.type_key = p_type)
        and (coalesce(trim(p_q), '') = '' or x.to_email ilike '%' || trim(p_q) || '%' or x.subject ilike '%' || trim(p_q) || '%')
        and (p_before is null or x.id < p_before)
      order by x.id desc limit 100) o
    join public.email_types t on t.key = o.type_key left join public.profiles p on p.id = o.user_id), '[]');
end $$;

create or replace function public.admin_email_type_save(p_key text, p_subject text, p_body text, p_button text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.email_types;
begin
  perform public.admin_require('communications');
  select * into t from public.email_types where key = p_key for update;
  if not found then raise exception 'Email type not found'; end if;
  if t.managed_by <> 'app' then raise exception 'Sign-in emails are edited in Supabase Auth templates'; end if;
  if not coalesce(p_enabled, true) and t.category not in ('reminder','announcement') then
    raise exception 'Security, service and transaction emails always stay on'; end if;
  if length(trim(coalesce(p_subject, ''))) < 2 then raise exception 'Give it a subject'; end if;
  if length(coalesce(p_body, '')) > 4000 then raise exception 'Keep the text under 4,000 characters'; end if;
  if length(trim(coalesce(p_button, ''))) < 2 then raise exception 'Give the button a label'; end if;
  if p_key = 'daily_digest' and position('{{items}}' in p_body) = 0 then raise exception 'The daily summary text must keep {{items}} (the list of updates)'; end if;
  update public.email_types set subject = left(trim(p_subject), 200), body = p_body, button_label = left(trim(p_button), 40),
    enabled = coalesce(p_enabled, true), updated_at = now(), updated_by = auth.uid()
  where key = p_key;
end $$;

create or replace function public.admin_email_suppressions(p_include_removed boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return coalesce((select jsonb_agg(jsonb_build_object('email', s.email, 'reason', s.reason, 'detail', s.detail, 'created_at', s.created_at,
      'removed_at', s.removed_at, 'removed_note', s.removed_note,
      'name', (select p.full_name from public.profiles p join auth.users u on u.id = p.id where lower(u.email) = s.email limit 1))
      order by s.removed_at is not null, s.created_at desc)
    from (select * from public.email_suppressions where coalesce(p_include_removed, false) or removed_at is null order by created_at desc limit 300) s), '[]');
end $$;

-- Lift a block (kept as history). A spam complaint needs a note: only lift it if the person asked for email again.
create or replace function public.admin_email_unsuppress(p_email text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.email_suppressions;
begin
  perform public.admin_require('communications');
  select * into s from public.email_suppressions where email = lower(trim(p_email)) and removed_at is null for update;
  if not found then raise exception 'That address isn''t on the do-not-email list'; end if;
  if s.reason = 'complained' and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'This person marked an email as spam. Add a note saying they asked to get email again'; end if;
  update public.email_suppressions set removed_at = now(), removed_by = auth.uid(), removed_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
    where email = s.email;
  perform public.admin_audit_write('unsuppress email', 'email_suppressions', s.email, to_jsonb(s), jsonb_build_object('removed', true), p_note);
end $$;

create or replace function public.admin_email_suppress(p_email text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare a text := lower(trim(coalesce(p_email, '')));
begin
  perform public.admin_require('communications');
  if a !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Enter a valid email address'; end if;
  insert into public.email_suppressions (email, reason, detail, created_by) values (a, 'manual', nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid())
  on conflict (email) do update set reason = 'manual', detail = excluded.detail, created_at = now(), created_by = auth.uid(),
    removed_at = null, removed_by = null, removed_note = null;
  perform public.admin_audit_write('suppress email', 'email_suppressions', a, null, jsonb_build_object('reason', 'manual'), p_note);
end $$;

-- ---------- grants ----------
revoke execute on function public.email_block_reason(uuid,text,text), public.email_failure_check(), public.email_event(text,text,text,text[],text,text),
  public.trg_email_kick_soon(), public.email_digest_send(boolean) from public, anon, authenticated;
grant execute on function public.email_event(text,text,text,text[],text,text) to service_role;
do $$ declare f text; begin
  foreach f in array array['set_email_choices(text[],boolean)','admin_email_suppressions(boolean)','admin_email_unsuppress(text,text)','admin_email_suppress(text,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- schedule ----------
select cron.schedule('mavs-email-digest', '12 * * * *', 'select public.email_digest_send()');
