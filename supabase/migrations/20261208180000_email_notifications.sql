-- Phase 11: Email notifications.
--
-- Reuses what's already here instead of building a second system:
--   * notifications (+ notify_user / notify_org / notify_coordinators and the triggers on quotes, staffing, offers, changes, hours,
--     invoices, rentals...) already decide WHO may hear about each thing. Every new notification of an emailable kind is copied into
--     email_outbox for the same person, so email recipients are exactly the in-app recipients and no access rule is duplicated.
--   * Communications (comm_messages / comm_deliveries): email deliveries recorded "held" now flow into the same outbox.
--   * comm_prefs: gains a "reminders by email" switch next to the existing marketing (announcements) switches and unsubscribe token.
-- New here: email_types (admin-editable subject/body, on/off for optional types), email_outbox (queue + delivery log, one row per
-- idempotency key), a few notifications that were missing (show changes, cancellation, schedule changes, reminders), and the worker
-- hooks for the send-email Edge Function. Nothing leaves MyAVSpace until an admin turns email on (pilot_settings email_provider).
-- Emails carry only the notification line and a button back into the signed-in app: no contact details, pay, files or notes.

create table public.rollback_platform_p11 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p11 enable row level security;
revoke all on public.rollback_platform_p11 from anon, authenticated;
insert into public.rollback_platform_p11 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('my_comm_prefs');

create extension if not exists pg_net;

-- ---------- member choices ----------
alter table public.comm_prefs add column if not exists email_reminders boolean not null default true,
  add column if not exists reminders_unsubscribed_at timestamptz;

-- ---------- email types (templates + switches) ----------
-- category: security / service / transaction are essential and can't be turned off (by admins or members);
-- reminder and announcement are optional: admins can switch the type off, members can opt out.
create table public.email_types (
  key text primary key,
  label text not null,
  description text,
  category text not null check (category in ('security','service','transaction','reminder','announcement')),
  recipients text,
  kinds text[] not null default '{}',
  managed_by text not null default 'app' check (managed_by in ('app','supabase_auth')),
  enabled boolean not null default true,
  subject text not null check (length(subject) between 2 and 200),
  body text not null check (length(body) <= 4000),
  button_label text not null default 'Open in MyAVSpace' check (length(button_label) between 2 and 40),
  sort int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint email_types_essential_on check (enabled or category in ('reminder','announcement')));

alter table public.email_types enable row level security;
revoke all on public.email_types from anon, authenticated;

insert into public.email_types (key, label, category, recipients, kinds, managed_by, subject, body, button_label, sort, description) values
 ('auth_confirm', 'Confirm email address', 'security', 'The person signing up', '{}', 'supabase_auth', 'Confirm your MyAVSpace email', 'Sent by Supabase Auth.', 'Confirm email', 1, 'Edit in supabase/templates/confirmation.html, then paste into Supabase > Authentication > Emails.'),
 ('auth_magic_link', 'Sign-in link', 'security', 'The person signing in', '{}', 'supabase_auth', 'Your MyAVSpace sign-in link', 'Sent by Supabase Auth.', 'Sign in', 2, 'supabase/templates/magic_link.html'),
 ('auth_recovery', 'Password reset', 'security', 'The account owner', '{}', 'supabase_auth', 'Reset your MyAVSpace password', 'Sent by Supabase Auth.', 'Reset password', 3, 'supabase/templates/recovery.html'),
 ('auth_invite', 'Admin / Auth invitation', 'security', 'The invited person', '{}', 'supabase_auth', 'You''re invited to MyAVSpace', 'Sent by Supabase Auth.', 'Accept invite', 4, 'supabase/templates/invite.html'),
 ('auth_email_change', 'Email change', 'security', 'The account owner', '{}', 'supabase_auth', 'Confirm your new MyAVSpace email', 'Sent by Supabase Auth.', 'Confirm change', 5, 'supabase/templates/email_change.html'),
 ('account_invite', 'Company invitation', 'transaction', 'Someone a company invites who has no account yet', '{}', 'app',
   '{{inviter}} invited you to {{platform}}', 'Hi there,' || chr(10) || chr(10) || '{{inviter}} invited you to join {{org}} on {{platform}}, the workspace for live-event AV crews and companies.' || chr(10) || chr(10) || 'Sign in with this email address to accept. We''ll email you a one-time sign-in link.', 'Accept invitation', 10, 'Sent when a company adds someone on Team & invites.'),
 ('quote_request', 'New quote request', 'transaction', 'Production company members', '{qr_new}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see the brief and send your quote.', 'View request', 20, 'A planner asked your company for a quote.'),
 ('quote_received', 'Quote received', 'transaction', 'Planner company members', '{quote,qr_quoted}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to review the details and approve or ask for changes.', 'Review quote', 21, NULL),
 ('quote_update', 'Quote decision', 'transaction', 'Production company members', '{quote_approved,quote_changes,qr_selected,qr_declined,qr_closed}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace for the details.', 'Open quote', 22, NULL),
 ('staffing_request', 'Staffing request received', 'transaction', 'Labor company members, or the production company''s labor coordinators for in-house work', '{staffing}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see the dates, call times and requirements and to send offers to your crew.', 'View request', 30, NULL),
 ('staffing_update', 'Staffing handed back', 'transaction', 'Production company labor coordinators', '{staffing_returned}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to route the remaining positions.', 'Open show', 31, NULL),
 ('offer_received', 'Booking offer', 'transaction', 'The freelancer or team member offered the work', '{offer}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || 'You have a new booking offer: {{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see the call time, location and rate, then accept or decline.', 'Answer offer', 40, NULL),
 ('booking_confirmed', 'Booking confirmation', 'transaction', 'The freelancer or team member who accepted', '{}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Your call details are on your MyAVSpace schedule. We''ll let you know if anything changes.', 'View my schedule', 41, 'A receipt for the person who confirmed.'),
 ('offer_response', 'Crew accepted or declined', 'transaction', 'The labor company that sent the offer, and the production company for confirmations', '{offer_confirmed,offer_declined,crew_confirmed,unavailable}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see the roster.', 'Open roster', 42, NULL),
 ('schedule_change', 'Call time or schedule changed', 'transaction', 'Booked crew and the companies working the position', '{call_change,call_change_ok,schedule_changed}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see the new schedule and confirm if asked.', 'See the change', 50, NULL),
 ('event_update', 'Show details changed', 'transaction', 'Everyone on the show', '{event_updated}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see what changed.', 'Open show', 51, 'Name, venue, city or dates changed.'),
 ('event_canceled', 'Show canceled', 'transaction', 'Everyone on the show, including crew with open offers', '{event_canceled}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace for details from the production company.', 'Open show', 52, NULL),
 ('change_request', 'Change requests', 'transaction', 'Planner and production company members', '{change_request,change_proposed,change_approved,change_declined,change_revisions}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to review it.', 'Review change', 53, NULL),
 ('checkin_lead', 'Check-in lead assigned', 'transaction', 'The person made check-in lead', '{lead}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'You''ll check crew in on show day in MyAVSpace.', 'Open show', 54, NULL),
 ('task_assigned', 'Task assigned', 'transaction', 'The task owner', '{task}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open tasks', 55, NULL),
 ('hours', 'Worked hours', 'transaction', 'The labor company (submitted) or the crew member (approved / needs a fix)', '{hours,hours_approved,hours_correction}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open MyAVSpace', 56, NULL),
 ('invoice', 'Invoices', 'transaction', 'The company or person billed, or the sender when it''s paid or voided', '{invoice,labor_invoice,labor_invoice_paid,labor_invoice_void,crew_invoice,crew_paid}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to see it. MyAVSpace doesn''t take payments yet.', 'View invoice', 57, NULL),
 ('rental_update', 'Rental orders', 'transaction', 'The renting company and the rental company', '{rental_new,rental_quoted,rental_accepted,rental_declined,rental_cancelled,rental_closed,rental_delivered,rental_returned}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open rentals', 58, NULL),
 ('checkin_reminder', 'Call / check-in reminders', 'reminder', 'Booked crew (day before) and check-in leads (show day)', '{checkin_due}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}', 'Open MyAVSpace', 70, NULL),
 ('invoice_reminder', 'Invoice needed', 'reminder', 'Production company admins and outside labor coordinators after the show', '{invoice_needed}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Open MyAVSpace to create the invoice.', 'Create invoice', 71, NULL),
 ('review_available', 'Post-show recap', 'reminder', 'Production company admins and outside labor company admins', '{recap_ready}', 'app',
   '{{title}}', 'Hi {{first_name}},' || chr(10) || chr(10) || '{{title}}' || chr(10) || chr(10) || 'Look back at crew, hours and gear, and leave notes for next time.', 'Open recap', 72, NULL),
 ('service_message', 'Service messages (Communications)', 'service', 'The audience an admin picks in Communications', '{}', 'app',
   'Uses the message''s own subject', 'Uses the message''s own text', 'Open MyAVSpace', 90, 'Subject and text come from the message in Communications.'),
 ('announcement', 'Announcements (Communications)', 'announcement', 'Members who opted in to news and offers by email', '{}', 'app',
   'Uses the message''s own subject', 'Uses the message''s own text', 'Open MyAVSpace', 91, 'Subject and text come from the message in Communications. Includes an unsubscribe link.');

-- ---------- outbox: queue + delivery log ----------
create table public.email_outbox (
  id bigserial primary key,
  idem_key text not null unique,
  type_key text not null references public.email_types(key),
  user_id uuid references auth.users(id) on delete set null,
  to_email text not null,
  event_id uuid,
  notification_id uuid,
  comm_delivery_id bigint,
  vars jsonb not null default '{}',
  subject text,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  skip_reason text,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 days',
  locked_at timestamptz,
  provider_id text,
  last_error text,
  retried_by uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now());
create index email_outbox_due on public.email_outbox (next_attempt_at) where status = 'queued';
create index email_outbox_recent on public.email_outbox (created_at desc);
create index email_outbox_user on public.email_outbox (user_id);
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
revoke all on sequence public.email_outbox_id_seq from anon, authenticated;

-- ---------- helpers ----------
create or replace function public.email_allowed(p_user uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_category in ('security','service','transaction') then true
    when p_category = 'reminder' then coalesce((select email_reminders and reminders_unsubscribed_at is null from public.comm_prefs where user_id = p_user), true)
    when p_category = 'announcement' then coalesce((select marketing_email and email_unsubscribed_at is null from public.comm_prefs where user_id = p_user), false)
    else false end $$;

-- Queue one email for one person, once per key. Records a "skipped" row (with the reason) instead of sending when it shouldn't go.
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

-- Every new in-app notification of an emailable kind also goes out by email to the same person.
-- Never lets an email problem break the action that created the notification.
create or replace function public.trg_notification_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  select key into k from public.email_types where new.kind = any(kinds) and managed_by = 'app' order by sort limit 1;
  if k is not null then
    perform public.email_enqueue(k, new.user_id, 'n:' || new.id, jsonb_build_object('title', new.title, 'link', new.link), new.event_id, new.id);
  end if;
  return new;
exception when others then
  raise warning 'email enqueue failed for notification %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger notification_email after insert on public.notifications for each row execute function public.trg_notification_email();

-- Communications: email deliveries recorded "held" go to the outbox (tests included, so admins see the real email).
create or replace function public.trg_comm_delivery_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cat text;
begin
  if new.channel = 'email' and new.status = 'held' then
    select category into cat from public.comm_messages where id = new.message_id;
    perform public.email_enqueue(case when cat = 'service' then 'service_message' else 'announcement' end, new.user_id, 'c:' || new.id,
      jsonb_build_object('is_test', new.is_test), null, null, new.id);
  end if;
  return new;
exception when others then
  raise warning 'email enqueue failed for comm delivery %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger comm_delivery_email after insert on public.comm_deliveries for each row execute function public.trg_comm_delivery_email();

-- Company invitations: email the invited address when they don't have an account yet (sign-up approvals for existing accounts are skipped).
create or replace function public.trg_invite_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.invited_by is not null and new.accepted_at is null and coalesce(new.platform_admin, false) = false and coalesce(new.independent, false) = false
     and not exists (select 1 from auth.users u where lower(u.email) = lower(new.email)) then
    perform public.email_enqueue('account_invite', null, 'inv:' || lower(new.email) || ':' || coalesce(new.org_id::text, new.freelancer_of::text, 'none') || ':' || extract(epoch from new.created_at)::bigint,
      jsonb_build_object('inviter', coalesce(nullif((select full_name from public.profiles where id = new.invited_by), ''), 'A company'),
        'org', coalesce((select name from public.orgs where id = coalesce(new.org_id, new.freelancer_of)), 'their company'),
        'link', '/login?email=' || lower(new.email)), null, null, null, new.email);
  end if;
  return new;
exception when others then
  raise warning 'invite email failed: %', sqlerrm;
  return new;
end $$;
create trigger invite_email after insert on public.pilot_invites for each row execute function public.trg_invite_email();

-- ---------- notifications that were missing ----------
alter table public.notifications add column if not exists dedupe_key text;
create unique index if not exists notifications_dedupe on public.notifications (dedupe_key) where dedupe_key is not null;

create or replace function public.notify_once(p_user uuid, p_event uuid, p_kind text, p_title text, p_link text, p_key text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link, dedupe_key)
  select p_user, p_event, p_kind, left(p_title, 240), p_link, p_key where p_user is not null
  on conflict (dedupe_key) where dedupe_key is not null do nothing $$;

-- Everyone who can open a show (same rules as event_role): planner and production members, outside labor companies with a share,
-- and crew with an open or confirmed booking.
create or replace function public.event_people(p_event uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.events e join public.memberships m on m.org_id = e.planner_org or m.org_id = e.production_org or m.org_id = e.labor_org where e.id = p_event
  union
  select m.user_id from public.staffing_requests r join public.events e on e.id = r.event_id join public.memberships m on m.org_id = r.labor_org
    where r.event_id = p_event and r.labor_org is not null and r.labor_org <> e.production_org and r.status <> 'draft'
  union
  select o.freelancer_id from public.offers o where o.event_id = p_event and o.status in ('sent','confirmed') $$;

create or replace function public.trg_events_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u uuid; canceled boolean := lower(coalesce(new.status, '')) in ('canceled','cancelled');
begin
  if canceled and lower(coalesce(old.status, '')) not in ('canceled','cancelled') then
    for u in select * from public.event_people(new.id) loop
      perform public.notify_user(u, new.id, 'event_canceled', 'Show canceled: ' || new.name || ' (' || to_char(new.start_date, 'Mon FMDD') || ')', '/events/' || new.id);
    end loop;
  elsif not canceled and (new.name, new.venue, new.city, new.start_date, new.end_date) is distinct from (old.name, old.venue, old.city, old.start_date, old.end_date) then
    for u in select * from public.event_people(new.id) loop
      perform public.notify_user(u, new.id, 'event_updated', 'Show details changed: ' || new.name || ' (' || to_char(new.start_date, 'Mon FMDD') ||
        case when new.end_date <> new.start_date then '–' || to_char(new.end_date, 'Mon FMDD') else '' end || ')', '/events/' || new.id);
    end loop;
  end if;
  return new;
end $$;
create trigger events_notify after update on public.events for each row execute function public.trg_events_notify();

-- A position that was already sent changes date, call, hours, room or assignment: tell the company working it and its booked crew.
create or replace function public.trg_staffing_schedule_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; ttl text; o record;
begin
  if old.status = 'draft' or new.status = 'draft' or new.labor_org is null
     or (new.work_date, new.call_time, new.hours, new.room, new.assignment_type) is not distinct from (old.work_date, old.call_time, old.hours, old.room, old.assignment_type) then
    return new;
  end if;
  select * into e from public.events where id = new.event_id;
  ttl := 'Schedule changed: ' || new.position || ' on ' || to_char(new.work_date, 'Mon FMDD') || ', call ' || to_char(new.call_time, 'FMHH12:MI AM') ||
    coalesce(' · ' || new.room, '') || ' · ' || e.name;
  if new.labor_org = e.production_org then
    perform public.notify_coordinators(new.labor_org, new.event_id, 'schedule_changed', ttl, '/events/' || new.event_id);
  else
    perform public.notify_org(new.labor_org, new.event_id, 'schedule_changed', ttl, '/events/' || new.event_id);
  end if;
  for o in select freelancer_id from public.offers where request_id = new.id and status in ('sent','confirmed') loop
    perform public.notify_user(o.freelancer_id, new.event_id, 'schedule_changed', 'Your schedule changed: ' || new.position || ' · ' || e.name, '/schedule?v=agenda');
  end loop;
  return new;
end $$;
create trigger staffing_schedule_notify after update on public.staffing_requests for each row execute function public.trg_staffing_schedule_notify();

-- Booking receipt for the person who accepted (email only: they just did it in the app).
create or replace function public.trg_offer_receipt_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pos text; ev text;
begin
  if new.status = 'confirmed' and old.status = 'sent' then
    select position into pos from public.staffing_requests where id = new.request_id;
    select name into ev from public.events where id = new.event_id;
    perform public.email_enqueue('booking_confirmed', new.freelancer_id, 'o:' || new.id || ':confirmed',
      jsonb_build_object('title', 'You''re confirmed: ' || coalesce(pos, 'crew') || ' · ' || coalesce(ev, 'show'), 'link', '/schedule?v=agenda'), new.event_id);
  end if;
  return new;
exception when others then
  raise warning 'booking receipt email failed: %', sqlerrm;
  return new;
end $$;
create trigger offer_receipt_email after update on public.offers for each row execute function public.trg_offer_receipt_email();

-- Reminders (hourly job, 8 AM to 9 PM platform time). Each one is created once (dedupe key), in-app and by email.
create or replace function public.reminders_due() returns int
language plpgsql security definer set search_path = '' as $$
declare tz text := coalesce((select value from public.pilot_settings where key = 'timezone'), 'America/Chicago');
  today date := public.pilot_today(); hr int; n int := 0; r record;
begin
  hr := extract(hour from now() at time zone tz);
  if hr < 8 or hr >= 21 then return 0; end if;
  -- Crew: call tomorrow.
  for r in select o.id, o.freelancer_id, o.event_id, s.position, s.work_date, coalesce(o.call_time, s.call_time) ct, e.name
      from public.offers o join public.staffing_requests s on s.id = o.request_id join public.events e on e.id = o.event_id
      where o.status = 'confirmed' and s.work_date = today + 1 and lower(coalesce(e.status, '')) not in ('canceled','cancelled') loop
    perform public.notify_once(r.freelancer_id, r.event_id, 'checkin_due', 'Tomorrow: ' || r.position || ', call ' || to_char(r.ct, 'FMHH12:MI AM') || ' · ' || r.name ||
      '. Check in when you arrive.', '/schedule?v=agenda', 'call:' || r.id || ':' || r.work_date);
    n := n + 1;
  end loop;
  -- Check-in leads: show day.
  for r in select l.id, l.lead_user, l.event_id, l.work_date, e.name from public.show_leads l join public.events e on e.id = l.event_id
      where l.work_date = today and l.lead_user is not null and lower(coalesce(e.status, '')) not in ('canceled','cancelled') loop
    perform public.notify_once(r.lead_user, r.event_id, 'checkin_due', 'Check-in is due today · ' || r.name, '/events/' || r.event_id || '/day', 'lead:' || r.id || ':' || r.work_date);
    n := n + 1;
  end loop;
  -- Invoice needed: production company admins, show over (last 14 days), quote approved, no invoice sent yet.
  for r in select e.id, e.name, m.user_id from public.events e join public.memberships m on m.org_id = e.production_org and m.role = 'admin'
      where e.end_date < today and e.end_date >= today - 14 and lower(coalesce(e.status, '')) not in ('canceled','cancelled')
        and exists (select 1 from public.quotes q where q.event_id = e.id and q.status = 'approved')
        and not exists (select 1 from public.invoices i where i.event_id = e.id and i.status in ('sent','paid')) loop
    perform public.notify_once(r.user_id, r.id, 'invoice_needed', 'Ready to invoice the client: ' || r.name, '/events/' || r.id || '/money', 'invneed:p:' || r.id || ':' || r.user_id);
    n := n + 1;
  end loop;
  -- Invoice needed: outside labor companies with approved hours and no labor invoice for the show.
  for r in select distinct e.id, e.name, m.user_id from public.worked_hours w join public.offers o on o.id = w.offer_id
      join public.staffing_requests s on s.id = o.request_id join public.events e on e.id = w.event_id
      join public.memberships m on m.org_id = s.labor_org and (m.role = 'admin' or m.department = 'labor')
      where w.status = 'approved' and s.labor_org <> e.production_org and e.end_date < today and e.end_date >= today - 14
        and not exists (select 1 from public.labor_invoices li where li.event_id = e.id and li.labor_org = s.labor_org and li.status <> 'void') loop
    perform public.notify_once(r.user_id, r.id, 'invoice_needed', 'Approved hours are ready to bill: ' || r.name, '/events/' || r.id || '/bill', 'invneed:l:' || r.id || ':' || r.user_id);
    n := n + 1;
  end loop;
  -- Recap available: shows that ended in the last three days.
  for r in select e.id, e.name, m.user_id from public.events e join public.memberships m on m.org_id = e.production_org and m.role = 'admin'
      where e.end_date between today - 3 and today - 1 and lower(coalesce(e.status, '')) not in ('canceled','cancelled')
    union
    select e.id, e.name, m.user_id from public.events e join public.staffing_requests s on s.event_id = e.id and s.labor_org <> e.production_org and s.status <> 'draft'
      join public.memberships m on m.org_id = s.labor_org and m.role = 'admin'
      where e.end_date between today - 3 and today - 1 and lower(coalesce(e.status, '')) not in ('canceled','cancelled') loop
    perform public.notify_once(r.user_id, r.id, 'recap_ready', 'Show recap is ready: ' || r.name, '/events/' || r.id || '/recap', 'recap:' || r.id || ':' || r.user_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- worker (called only by the send-email Edge Function with the service role) ----------
create or replace function public.email_claim(p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.email_outbox; t public.email_types; m public.comm_messages; out jsonb := '[]'; s jsonb; first text; tok text; subj text; body text; btn text; lnk text;
begin
  if coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none') = 'none' then return out; end if;
  update public.email_outbox set status = 'skipped', skip_reason = 'Expired before it could be sent', updated_at = now() where status = 'queued' and expires_at < now();
  -- A worker that died mid-send: try again with the same idempotency key (the provider drops the repeat if the first one went out).
  update public.email_outbox set status = 'queued', locked_at = null, updated_at = now() where status = 'sending' and locked_at < now() - interval '10 minutes';
  select jsonb_object_agg(key, value) into s from public.pilot_settings where key in ('platform_name','mailing_address','support_email','website_url');
  for r in select * from public.email_outbox where status = 'queued' and next_attempt_at <= now() order by id
      limit least(greatest(coalesce(p_limit, 20), 1), 100) for update skip locked loop
    select * into t from public.email_types where key = r.type_key;
    if not t.enabled or (r.user_id is not null and not public.email_allowed(r.user_id, t.category)) then
      update public.email_outbox set status = 'skipped', updated_at = now(),
        skip_reason = case when not t.enabled then 'This email type is turned off' else 'Member turned this email off' end where id = r.id;
      continue;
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
  return out;
end $$;

create or replace function public.email_mark(p_id bigint, p_ok boolean, p_provider_id text, p_error text, p_permanent boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d bigint;
begin
  if coalesce(p_ok, false) then
    update public.email_outbox set status = 'sent', sent_at = now(), provider_id = left(p_provider_id, 100), last_error = null, locked_at = null, updated_at = now()
      where id = p_id and status = 'sending' returning comm_delivery_id into d;
    if d is not null then update public.comm_deliveries set status = 'delivered' where id = d and channel = 'email'; end if;
  else
    update public.email_outbox set status = case when coalesce(p_permanent, false) or attempts >= 5 then 'failed' else 'queued' end,
      next_attempt_at = now() + make_interval(mins => least(power(2, attempts)::int, 60)), last_error = left(coalesce(p_error, 'Unknown error'), 500),
      locked_at = null, updated_at = now()
      where id = p_id and status = 'sending';
  end if;
end $$;

-- pg_cron -> Edge Function. The function's URL and shared secret live in Supabase Vault (never in the repo or the app).
create or replace function public.email_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare u text; s text;
begin
  if coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none') = 'none' then return; end if;
  if not exists (select 1 from public.email_outbox where (status = 'queued' and next_attempt_at <= now()) or (status = 'sending' and locked_at < now() - interval '10 minutes')) then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'email_worker_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'email_worker_secret';
  if u is null or s is null then return; end if;
  perform net.http_post(url := u, headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', s), body := '{}'::jsonb, timeout_milliseconds := 55000);
end $$;

-- ---------- member side ----------
create or replace function public.my_comm_prefs() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return (select jsonb_build_object('marketing_in_app', marketing_in_app, 'marketing_email', marketing_email and email_unsubscribed_at is null,
      'email_reminders', email_reminders and reminders_unsubscribed_at is null)
    from public.comm_prefs where user_id = auth.uid());
end $$;

create or replace function public.set_message_prefs(p_in_app boolean, p_email boolean, p_reminders boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.comm_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.comm_prefs set marketing_in_app = coalesce(p_in_app, true), marketing_email = coalesce(p_email, false),
    email_unsubscribed_at = case when coalesce(p_email, false) then null else email_unsubscribed_at end,
    email_reminders = coalesce(p_reminders, true),
    reminders_unsubscribed_at = case when coalesce(p_reminders, true) then null else coalesce(reminders_unsubscribed_at, now()) end,
    updated_at = now()
  where user_id = auth.uid();
end $$;

-- Unsubscribe from an optional email category from the link in the email (works signed out; essential email can't be turned off).
create or replace function public.comm_unsubscribe_category(p_token text, p_cat text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(length(p_token), 0) <> 64 then return 'invalid'; end if;
  if p_cat = 'reminders' then
    update public.comm_prefs set email_reminders = false, reminders_unsubscribed_at = coalesce(reminders_unsubscribed_at, now()), updated_at = now() where unsub_token = p_token;
  elsif coalesce(p_cat, 'announcements') = 'announcements' then
    update public.comm_prefs set marketing_email = false, email_unsubscribed_at = coalesce(email_unsubscribed_at, now()), updated_at = now() where unsub_token = p_token;
  else return 'invalid';
  end if;
  return case when found then 'ok' else 'invalid' end;
end $$;

-- ---------- admin side (Communications permission; switching email on/off needs Settings and a fresh sign-in) ----------
create or replace function public.admin_email_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return jsonb_build_object(
    'provider', coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none'),
    'worker_configured', (select count(*) = 2 from vault.secrets where name in ('email_worker_url','email_worker_secret')),
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.email_outbox where created_at > now() - interval '7 days' group by status) x), '{}'),
    'waiting', (select count(*) from public.email_outbox where status = 'queued'),
    'failed_24h', (select count(*) from public.email_outbox where status = 'failed' and updated_at > now() - interval '24 hours'),
    'last_sent', (select max(sent_at) from public.email_outbox),
    'types', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'description', t.description, 'category', t.category,
        'recipients', t.recipients, 'managed_by', t.managed_by, 'enabled', t.enabled, 'subject', t.subject, 'body', t.body, 'button_label', t.button_label,
        'updated_at', t.updated_at, 'sent_7d', (select count(*) from public.email_outbox o where o.type_key = t.key and o.status = 'sent' and o.created_at > now() - interval '7 days'))
      order by t.sort, t.key) from public.email_types t), '[]'));
end $$;

create or replace function public.admin_email_log(p_status text, p_type text, p_q text, p_before bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'to', o.to_email, 'name', p.full_name, 'type', o.type_key, 'type_label', t.label,
      'subject', o.subject, 'status', o.status, 'reason', coalesce(o.skip_reason, o.last_error), 'attempts', o.attempts,
      'created_at', o.created_at, 'sent_at', o.sent_at, 'updated_at', o.updated_at) order by o.id desc)
    from (select * from public.email_outbox x
      where (coalesce(p_status, '') = '' or x.status = p_status) and (coalesce(p_type, '') = '' or x.type_key = p_type)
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
  update public.email_types set subject = left(trim(p_subject), 200), body = p_body, button_label = left(trim(p_button), 40),
    enabled = coalesce(p_enabled, true), updated_at = now(), updated_by = auth.uid()
  where key = p_key;
end $$;

-- Retry a failed email. Same idempotency key, so the provider won't send it twice if the first try actually went out.
create or replace function public.admin_email_retry(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b jsonb;
begin
  perform public.admin_require('communications');
  select to_jsonb(o) - 'vars' into b from public.email_outbox o where id = p_id and status = 'failed' for update;
  if b is null then raise exception 'Only failed emails can be retried'; end if;
  update public.email_outbox set status = 'queued', attempts = 0, next_attempt_at = now(), expires_at = greatest(expires_at, now() + interval '1 day'),
    retried_by = auth.uid(), updated_at = now() where id = p_id;
  perform public.admin_audit_write('retry email_outbox', 'email_outbox', p_id::text, b, jsonb_build_object('status', 'queued'), null);
end $$;

-- Send one sample of a type to the signed-in admin.
create or replace function public.admin_email_test(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.email_types; em text;
begin
  perform public.admin_require('communications');
  select * into t from public.email_types where key = p_key and managed_by = 'app';
  if not found or p_key in ('service_message','announcement') then raise exception 'Test Communications emails from the message itself'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into public.email_outbox (idem_key, type_key, user_id, to_email, vars, status, expires_at)
  values ('test:' || p_key || ':' || auth.uid() || ':' || extract(epoch from clock_timestamp()), p_key, auth.uid(), em,
    jsonb_build_object('title', '[Test] Sample: Audio A1 · Fall Client Mixer', 'link', '/notifications', 'inviter', 'Sample Company admin', 'org', 'Sample Company'),
    'queued', now() + interval '1 day');
end $$;

create or replace function public.admin_email_switch(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('settings');
  perform set_config('mavs.reason', case when p_on then 'Email sending turned on' else 'Email sending turned off' end, true);
  insert into public.pilot_settings (key, value) values ('email_provider', case when coalesce(p_on, false) then 'resend' else 'none' end)
  on conflict (key) do update set value = excluded.value;
end $$;

do $$ begin
  execute 'create trigger audit_admin_change after insert or update or delete on public.email_types for each row execute function public.audit_admin_change()';
end $$;

-- ---------- grants ----------
revoke execute on function public.email_allowed(uuid,text), public.email_enqueue(text,uuid,text,jsonb,uuid,uuid,bigint,text), public.email_fill(text,jsonb,text,jsonb),
  public.notify_once(uuid,uuid,text,text,text,text), public.event_people(uuid), public.reminders_due(), public.email_kick(),
  public.email_claim(integer), public.email_mark(bigint,boolean,text,text,boolean) from public, anon, authenticated;
grant execute on function public.email_claim(integer), public.email_mark(bigint,boolean,text,text,boolean) to service_role;
grant execute on function public.comm_unsubscribe_category(text,text) to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['set_message_prefs(boolean,boolean,boolean)','admin_email_overview()','admin_email_log(text,text,text,bigint)',
    'admin_email_type_save(text,text,text,text,boolean)','admin_email_retry(bigint)','admin_email_test(text)','admin_email_switch(boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- schedules ----------
select cron.schedule('mavs-email-worker', '* * * * *', 'select public.email_kick()');
select cron.schedule('mavs-reminders', '7 * * * *', 'select public.reminders_due()');
