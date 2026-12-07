-- MAVS Admin security: roles and permissions, invite-only admins, admin sessions (15 min idle lock, 8 h limit),
-- MFA (AAL2) enforcement, fresh sign-in for sensitive actions, login lockouts, security alerts and an append-only audit log.
-- Rollback: supabase/rollback/20261207200000_admin_security_rollback.sql.

-- 0. Keep the current definitions of every function this migration changes, for the rollback script.
create table public.rollback_admin_security (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_admin_security enable row level security;
revoke all on public.rollback_admin_security from anon, authenticated;
insert into public.rollback_admin_security (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('is_pilot_admin','admin_require','accept_pilot_invite','admin_account_guard',
  'admin_account_update','admin_accounts','admin_set_auto_approve','admin_set_plan','admin_account_block','admin_account_suspend','admin_account_approval',
  'admin_media_remove','admin_media_save','admin_move','admin_question_remove','admin_question_save','admin_quiz_ensure','admin_quiz_get','admin_quiz_list',
  'admin_quiz_results','admin_quiz_settings','admin_quiz_status','admin_requirement_remove','admin_requirement_save','admin_section_remove','admin_section_save',
  'admin_tech_history','admin_gear_bank','admin_import_positions','admin_save_department','admin_save_gear','admin_save_gear_question','admin_save_position',
  'admin_set_position_active','quiz_bank','admin_resolve_review');

-- 1. Admin membership with roles and permissions (replaces the pilot_admins table; one system).
create table public.admin_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin','account_admin','billing_admin','content_admin','support_admin')),
  permissions text[] not null default '{}' check (permissions <@ array['accounts','billing','content','support']::text[]),
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  revoked_at timestamptz, revoked_by uuid, revoke_reason text
);
alter table public.admin_members enable row level security;
revoke all on public.admin_members from anon, authenticated;

insert into public.admin_members (user_id, role, permissions)
select user_id, 'super_admin', array['accounts','billing','content','support'] from public.pilot_admins
on conflict do nothing;

drop table public.pilot_admins;
-- Same name, now read from admin_members, so existing functions keep working. No grants: functions only.
create view public.pilot_admins as select user_id from public.admin_members where status = 'active';
revoke all on public.pilot_admins from anon, authenticated;

-- Role presets (Super Admin can add individual permissions on top).
create or replace function public.admin_role_perms(p_role text) returns text[] language sql immutable set search_path = '' as $$
  select case p_role when 'super_admin' then array['accounts','billing','content','support']
    when 'account_admin' then array['accounts'] when 'billing_admin' then array['billing']
    when 'content_admin' then array['content'] when 'support_admin' then array['support'] else array[]::text[] end $$;

-- Never remove or demote the last active Super Admin.
create or replace function public.admin_members_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'super_admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'super_admin' or new.status <> 'active')
     and not exists (select 1 from public.admin_members m where m.user_id <> old.user_id and m.role = 'super_admin' and m.status = 'active') then
    raise exception 'This is the last active Super Admin. Add another Super Admin first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger admin_members_guard before update or delete on public.admin_members for each row execute function public.admin_members_guard();

-- 2. Supporting tables. No grants to app roles: everything goes through the functions below.
create table public.admin_sessions (
  session_id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(), last_seen timestamptz not null default now(), locked boolean not null default false,
  ended_at timestamptz, end_reason text, ip text, user_agent text);
-- email null = one-time setup link that binds to whoever claims it with a verified email (used once, for the first owner).
create table public.admin_invites (
  id uuid primary key default gen_random_uuid(), email text, role text not null,
  permissions text[] not null default '{}', token_hash text not null unique,
  created_at timestamptz not null default now(), created_by uuid, expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz, accepted_by uuid, revoked_at timestamptz, revoked_by uuid);
create table public.admin_login_events (
  id bigserial primary key, at timestamptz not null default now(), email text, user_id uuid, ip text, user_agent text,
  ok boolean not null, reason text);
create index on public.admin_login_events (lower(email), at desc);
create index on public.admin_login_events (ip, at desc);
create table public.security_alerts (
  id bigserial primary key, at timestamptz not null default now(), kind text not null, user_id uuid, email text, detail text,
  ack_at timestamptz, ack_by uuid);
create table public.admin_audit (
  id bigserial primary key, at timestamptz not null default now(), admin_id uuid, admin_email text, action text not null,
  target_type text, target_id text, before jsonb, after jsonb, reason text, session_id uuid, aal text, ip text);
do $$ declare t text; begin
  foreach t in array array['admin_sessions','admin_invites','admin_login_events','security_alerts','admin_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.admin_login_events_id_seq, public.security_alerts_id_seq, public.admin_audit_id_seq from anon, authenticated;

-- Audit records cannot be changed or removed.
create or replace function public.admin_audit_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Audit records cannot be changed or deleted'; end $$;
create trigger admin_audit_no_update before update or delete on public.admin_audit for each row execute function public.admin_audit_immutable();
create trigger admin_audit_no_truncate before truncate on public.admin_audit for each statement execute function public.admin_audit_immutable();

insert into public.pilot_settings (key, value) values ('admin_mfa_required', 'false') on conflict (key) do nothing;

-- 3. Helpers.
create or replace function public.jwt_session() returns uuid language plpgsql stable set search_path = '' as $$
begin return nullif(auth.jwt() ->> 'session_id', '')::uuid; exception when others then return null; end $$;

create or replace function public.audit_clean(j jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(j, '{}'::jsonb) - 'token_hash' - 'encrypted_password' - 'password' - 'secret' - 'recovery_token' - 'confirmation_token' $$;

create or replace function public.admin_audit_write(p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid := public.jwt_session(); s record;
begin
  select aal::text as aal, host(ip) as ip into s from auth.sessions where id = sid;
  insert into public.admin_audit (admin_id, admin_email, action, target_type, target_id, before, after, reason, session_id, aal, ip)
  values (auth.uid(), (select email from auth.users where id = auth.uid()), p_action, p_target_type, p_target_id,
          public.audit_clean(p_before), public.audit_clean(p_after), nullif(trim(coalesce(p_reason, '')), ''), sid, s.aal, s.ip);
end $$;

create or replace function public.security_alert(p_kind text, p_user uuid, p_email text, p_detail text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- One alert of a kind per account per 15 minutes.
  if not exists (select 1 from public.security_alerts where kind = p_kind and coalesce(email, '') = coalesce(lower(p_email), '')
                 and at > now() - interval '15 minutes') then
    insert into public.security_alerts (kind, user_id, email, detail) values (p_kind, p_user, lower(p_email), p_detail);
  end if;
end $$;

-- 4. Admin session state. Everything is read live from the database (membership, account status,
-- the auth session row and its AAL), never from user metadata or permissions cached in the JWT.
create or replace function public.admin_session_state() returns text language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid := public.jwt_session(); m public.admin_members; c public.account_controls; u record; s record; a public.admin_sessions;
  has_factor boolean; req boolean;
begin
  if uid is null then return 'signed_out'; end if;
  select * into m from public.admin_members where user_id = uid;
  if not found or m.status <> 'active' then return 'not_admin'; end if;
  select * into c from public.account_controls where user_id = uid;
  if found and (c.blocked or c.approval <> 'approved' or (c.suspended_until is not null and c.suspended_until > now())) then return 'blocked'; end if;
  select email_confirmed_at, banned_until into u from auth.users where id = uid;
  if u.banned_until is not null and u.banned_until > now() then return 'blocked'; end if;
  if u.email_confirmed_at is null then return 'unverified'; end if;
  select created_at, not_after, aal::text as aal into s from auth.sessions where id = sid and user_id = uid;
  if not found then return 'login'; end if;
  if s.created_at < now() - interval '8 hours' or (s.not_after is not null and s.not_after < now()) then return 'expired'; end if;
  has_factor := exists (select 1 from auth.mfa_factors f where f.user_id = uid and f.status::text = 'verified');
  req := coalesce((select value from public.pilot_settings where key = 'admin_mfa_required'), 'false') = 'true';
  if not has_factor and req then return 'enroll'; end if;
  if has_factor and s.aal <> 'aal2' then return 'mfa'; end if;
  select * into a from public.admin_sessions where session_id = sid;
  if not found or a.ended_at is not null or a.user_id <> uid then return 'login'; end if;
  if a.locked or a.last_seen < now() - interval '15 minutes' then return 'locked'; end if;
  return 'ok';
end $$;

create or replace function public.is_pilot_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select public.admin_session_state() = 'ok' $$;

create or replace function public.admin_can(p_perm text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.admin_session_state() = 'ok' and exists (select 1 from public.admin_members m where m.user_id = auth.uid() and m.status = 'active'
    and (m.role = 'super_admin' or p_perm = any(m.permissions))) $$;

create or replace function public.admin_require() returns void language plpgsql stable security definer set search_path = '' as $$
declare st text := public.admin_session_state();
begin if st <> 'ok' then raise exception 'ADMIN_SESSION %: sign in to the MAVS Admin area again', st; end if; end $$;

create or replace function public.admin_require(p_perm text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not public.admin_can(p_perm) then raise exception 'ADMIN_DENIED: your admin role does not include %', p_perm; end if;
end $$;

create or replace function public.admin_require_any(p_perms text[]) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from unnest(p_perms) p where public.admin_can(p)) then raise exception 'ADMIN_DENIED: your admin role does not allow this'; end if;
end $$;

-- Fresh sign-in: the current session's latest password or authenticator check was within N minutes.
create or replace function public.admin_is_fresh(p_minutes int default 10) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select max(coalesce(c.updated_at, c.created_at)) from auth.mfa_amr_claims c where c.session_id = public.jwt_session()), '-infinity'::timestamptz)
    > now() - make_interval(mins => p_minutes) $$;

create or replace function public.admin_require_fresh(p_perm text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require(p_perm);
  if not public.admin_is_fresh() then raise exception 'REAUTH_REQUIRED: confirm it''s you to continue'; end if;
end $$;

create or replace function public.admin_is_super() returns boolean language sql stable security definer set search_path = '' as $$
  select public.admin_session_state() = 'ok' and exists (select 1 from public.admin_members where user_id = auth.uid() and status = 'active' and role = 'super_admin') $$;

create or replace function public.admin_require_super(p_fresh boolean) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not public.admin_is_super() then raise exception 'ADMIN_DENIED: only a Super Admin can do this'; end if;
  if p_fresh and not public.admin_is_fresh() then raise exception 'REAUTH_REQUIRED: confirm it''s you to continue'; end if;
end $$;

-- 5. Called on every admin page request: keeps the session alive, locks it after 15 idle minutes, ends it after 8 hours.
create or replace function public.admin_gate() returns text language plpgsql security definer set search_path = '' as $$
declare st text := public.admin_session_state(); sid uuid := public.jwt_session();
begin
  if st = 'ok' then update public.admin_sessions set last_seen = now() where session_id = sid;
  elsif st = 'locked' then update public.admin_sessions set locked = true where session_id = sid and not locked;
  elsif st = 'expired' then
    update public.admin_sessions set ended_at = now(), end_reason = 'expired after 8 hours' where session_id = sid and ended_at is null;
    delete from auth.sessions where id = sid and user_id = auth.uid();
  end if;
  return st;
end $$;

-- Starts (or unlocks) the admin session for the current sign-in, once MFA is satisfied.
create or replace function public.admin_session_start() returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); sid uuid := public.jwt_session(); st text := public.admin_session_state(); a public.admin_sessions; s record; em text; seen boolean;
begin
  if st not in ('login', 'locked', 'ok') then return st; end if;
  select * into a from public.admin_sessions where session_id = sid;
  if found then
    if a.ended_at is not null then return 'login'; end if;
    if st = 'locked' then
      if not public.admin_is_fresh(3) then return 'locked'; end if;
      update public.admin_sessions set locked = false, last_seen = now() where session_id = sid;
      perform public.admin_audit_write('admin.unlock', 'session', sid::text, null, null, null);
    end if;
    return 'ok';
  end if;
  if not public.admin_is_fresh(15) then return 'login'; end if;
  select host(ip) as ip, user_agent into s from auth.sessions where id = sid;
  select email into em from auth.users where id = uid;
  seen := exists (select 1 from public.admin_sessions where user_id = uid and user_agent is not distinct from s.user_agent);
  insert into public.admin_sessions (session_id, user_id, ip, user_agent) values (sid, uid, s.ip, s.user_agent);
  insert into public.admin_login_events (email, user_id, ip, user_agent, ok, reason) values (em, uid, s.ip, s.user_agent, true, 'signed in');
  if not seen and exists (select 1 from public.admin_sessions where user_id = uid and session_id <> sid) then
    perform public.security_alert('new_device', uid, em, 'Admin sign-in from a new device: ' || coalesce(left(s.user_agent, 120), 'unknown') || ' (' || coalesce(s.ip, '?') || ')');
  end if;
  return 'ok';
end $$;

-- What the signed-in person is, for menus and the admin sign-in flow.
create or replace function public.my_admin() returns table (role text, permissions text[], state text, has_factor boolean, mfa_required boolean, email_verified boolean)
language sql stable security definer set search_path = '' as $$
  select m.role, case when m.role = 'super_admin' then array['accounts','billing','content','support'] else m.permissions end,
    public.admin_session_state(),
    exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status::text = 'verified'),
    coalesce((select value from public.pilot_settings where key = 'admin_mfa_required'), 'false') = 'true',
    (select email_confirmed_at is not null from auth.users where id = m.user_id)
  from public.admin_members m where m.user_id = auth.uid() and m.status = 'active' $$;

-- 6. Sign-in lockout, checked and recorded by the admin sign-in page around each password attempt.
-- 5 failures for an email from one address, or 20 from one address, lock sign-in there for 15 minutes.
create or replace function public.admin_login_locked_until(p_email text, p_ip text) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  select case when count(*) >= 5 then max(at) + interval '15 minutes' end into a from public.admin_login_events
    where not ok and lower(email) = lower(trim(p_email)) and ip = p_ip and at > now() - interval '15 minutes';
  select case when count(*) >= 20 then max(at) + interval '15 minutes' end into b from public.admin_login_events
    where not ok and ip = p_ip and at > now() - interval '15 minutes';
  return greatest(a, b);
end $$;

create or replace function public.admin_login_failed(p_email text, p_ip text, p_user_agent text, p_reason text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare em text := lower(trim(coalesce(p_email, ''))); n int; uid uuid;
begin
  if (select count(*) from public.admin_login_events where ip = p_ip and at > now() - interval '1 hour') > 200 then
    return public.admin_login_locked_until(em, p_ip);
  end if;
  insert into public.admin_login_events (email, ip, user_agent, ok, reason) values (left(em, 200), left(p_ip, 64), left(p_user_agent, 300), false, left(p_reason, 80));
  select u.id into uid from auth.users u join public.admin_members m on m.user_id = u.id where lower(u.email) = em;
  if uid is not null then
    select count(*) into n from public.admin_login_events where not ok and lower(email) = em and at > now() - interval '15 minutes';
    if n >= 5 then perform public.security_alert('suspicious_login', uid, em, n || ' failed admin sign-ins in 15 minutes, latest from ' || coalesce(p_ip, '?')); end if;
  end if;
  return public.admin_login_locked_until(em, p_ip);
end $$;

-- Password or email changes on an admin account raise an alert.
create or replace function public.admin_auth_change_alert() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.admin_members where user_id = new.id) then
    if new.encrypted_password is distinct from old.encrypted_password then
      perform public.security_alert('password_changed', new.id, new.email, 'The admin account password was changed');
    end if;
    if new.email is distinct from old.email then
      perform public.security_alert('email_changed', new.id, old.email, 'Admin sign-in email changed to ' || coalesce(new.email, '?'));
    end if;
  end if;
  return new;
end $$;
create trigger admin_auth_change_alert after update of encrypted_password, email on auth.users for each row execute function public.admin_auth_change_alert();

-- 7. Invites. Only a Super Admin invites; the link carries a one-time token (only its hash is stored).
create or replace function public.admin_invite(p_email text, p_role text, p_permissions text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare em text := lower(trim(coalesce(p_email, ''))); tok text := encode(extensions.gen_random_bytes(24), 'hex'); perms text[]; iid uuid;
begin
  perform public.admin_require_super(true);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if p_role not in ('super_admin','account_admin','billing_admin','content_admin','support_admin') then raise exception 'Pick a role'; end if;
  if exists (select 1 from public.admin_members m join auth.users u on u.id = m.user_id where lower(u.email) = em and m.status = 'active') then
    raise exception 'That person is already an admin'; end if;
  perms := (select coalesce(array_agg(distinct p), '{}') from unnest(public.admin_role_perms(p_role) || coalesce(p_permissions, '{}')) p
            where p in ('accounts','billing','content','support'));
  update public.admin_invites set revoked_at = now(), revoked_by = auth.uid() where lower(email) = em and accepted_at is null and revoked_at is null;
  insert into public.admin_invites (email, role, permissions, token_hash, created_by)
  values (em, p_role, perms, encode(extensions.digest(tok, 'sha256'), 'hex'), auth.uid()) returning id into iid;
  -- Lets the invited person create a sign-in if they don't have one (no company, no admin rights by itself).
  if not exists (select 1 from auth.users where lower(email) = em) then
    insert into public.pilot_invites (email, invited_by, independent) values (em, auth.uid(), true) on conflict do nothing;
  end if;
  perform public.admin_audit_write('admin.invite', 'admin_invite', iid::text, null, jsonb_build_object('email', em, 'role', p_role, 'permissions', perms), null);
  return tok;
end $$;

create or replace function public.admin_invite_revoke(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  update public.admin_invites set revoked_at = now(), revoked_by = auth.uid() where id = p_id and accepted_at is null and revoked_at is null;
  perform public.admin_audit_write('admin.invite_revoke', 'admin_invite', p_id::text, null, null, null);
end $$;

-- Public: what an invite link is for (used by the accept page). Reveals nothing without the token.
create or replace function public.admin_invite_info(p_token text) returns table (email text, role text, state text, has_account boolean)
language sql stable security definer set search_path = '' as $$
  select i.email, i.role,
    case when i.accepted_at is not null then 'accepted' when i.revoked_at is not null then 'revoked' when i.expires_at < now() then 'expired' else 'open' end,
    i.email is not null and exists (select 1 from auth.users u where lower(u.email) = i.email)
  from public.admin_invites i where i.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') $$;

-- Setup links (no email on the invite) let the holder create a sign-in for the email they choose.
create or replace function public.admin_invite_register(p_token text, p_email text) returns void language plpgsql security definer set search_path = '' as $$
declare em text := lower(trim(coalesce(p_email, ''))); i public.admin_invites;
begin
  select * into i from public.admin_invites where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found or i.email is not null or i.accepted_at is not null or i.revoked_at is not null or i.expires_at < now() then
    raise exception 'This invite link is no longer valid.'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  insert into public.pilot_invites (email, invited_by, independent) values (em, i.created_by, true) on conflict do nothing;
end $$;

-- The invited person, signed in with a verified email (the invited one, if the invite names one), claims the invite.
create or replace function public.admin_claim_invite(p_token text) returns text language plpgsql security definer set search_path = '' as $$
declare i public.admin_invites; u record;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into i from public.admin_invites where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at < now() then raise exception 'This invite link is no longer valid. Ask a Super Admin for a new one.'; end if;
  select email, email_confirmed_at into u from auth.users where id = auth.uid();
  if i.email is not null and lower(u.email) <> i.email then raise exception 'Sign in with the email this invite was sent to (%).', i.email; end if;
  if u.email_confirmed_at is null then raise exception 'Confirm your email address first, then open the invite link again.'; end if;
  insert into public.admin_members (user_id, role, permissions, created_by, status)
  values (auth.uid(), i.role, i.permissions, i.created_by, 'active')
  on conflict (user_id) do update set role = excluded.role, permissions = excluded.permissions, status = 'active',
    revoked_at = null, revoked_by = null, revoke_reason = null, updated_by = i.created_by;
  update public.admin_invites set accepted_at = now(), accepted_by = auth.uid(), email = coalesce(email, lower(u.email)) where id = i.id;
  update public.profiles set role_title = coalesce(nullif(role_title, ''), 'MyAVSpace Admin') where id = auth.uid();
  perform public.admin_audit_write('admin.invite_accept', 'admin_member', auth.uid()::text, null, jsonb_build_object('role', i.role, 'permissions', i.permissions), null);
  perform public.security_alert('admin_added', auth.uid(), u.email, 'New administrator joined as ' || replace(i.role, '_', ' '));
  return i.role;
end $$;

-- 8. Super Admin: manage administrators.
create or replace function public.admin_set_member(p_user uuid, p_role text, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare perms text[];
begin
  perform public.admin_require_super(true);
  if p_user = auth.uid() then raise exception 'Another Super Admin has to change your own role'; end if;
  if p_role not in ('super_admin','account_admin','billing_admin','content_admin','support_admin') then raise exception 'Pick a role'; end if;
  perms := (select coalesce(array_agg(distinct p), '{}') from unnest(public.admin_role_perms(p_role) || coalesce(p_permissions, '{}')) p
            where p in ('accounts','billing','content','support'));
  update public.admin_members set role = p_role, permissions = perms, updated_by = auth.uid() where user_id = p_user and status = 'active';
  if not found then raise exception 'Administrator not found'; end if;
end $$;

create or replace function public.admin_revoke(p_user uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  if p_user = auth.uid() then raise exception 'You can''t revoke your own access'; end if;
  perform set_config('mavs.reason', coalesce(p_reason, ''), true);
  update public.admin_members set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = nullif(trim(coalesce(p_reason, '')), ''),
    updated_by = auth.uid() where user_id = p_user and status = 'active';
  if not found then raise exception 'Administrator not found'; end if;
  update public.admin_sessions set ended_at = now(), end_reason = 'access revoked' where user_id = p_user and ended_at is null;
  delete from auth.sessions where user_id = p_user;
  perform public.admin_audit_write('admin.sign_out_all', 'user', p_user::text, null, null, 'access revoked');
end $$;

create or replace function public.admin_restore(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  update public.admin_members set status = 'active', revoked_at = null, revoked_by = null, revoke_reason = null, updated_by = auth.uid()
  where user_id = p_user and status = 'revoked';
end $$;

-- Ends one session. Your own sessions need no fresh sign-in; anyone else's needs a Super Admin.
create or replace function public.admin_end_session(p_session uuid) returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  perform public.admin_require();
  select user_id into owner from auth.sessions where id = p_session;
  if owner is null then select user_id into owner from public.admin_sessions where session_id = p_session; end if;
  if owner is null then raise exception 'Session not found'; end if;
  if owner <> auth.uid() then perform public.admin_require_super(true); end if;
  update public.admin_sessions set ended_at = now(), end_reason = 'signed out by ' || case when owner = auth.uid() then 'owner' else 'Super Admin' end
  where session_id = p_session and ended_at is null;
  delete from auth.sessions where id = p_session;
  perform public.admin_audit_write('admin.end_session', 'session', p_session::text, null, jsonb_build_object('user_id', owner), null);
end $$;

create or replace function public.admin_sign_out_all(p_user uuid) returns int language plpgsql security definer set search_path = '' as $$
declare n int; target uuid := coalesce(p_user, auth.uid());
begin
  perform public.admin_require();
  if target <> auth.uid() then perform public.admin_require_super(true); end if;
  update public.admin_sessions set ended_at = now(), end_reason = 'signed out of all devices' where user_id = target and ended_at is null;
  delete from auth.sessions where user_id = target;
  get diagnostics n = row_count;
  perform public.admin_audit_write('admin.sign_out_all', 'user', target::text, null, jsonb_build_object('sessions_ended', n), null);
  return n;
end $$;

-- Removes another admin's authenticators (lost phone). They set up a new one at their next sign-in.
create or replace function public.admin_reset_mfa(p_user uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare em text; n int;
begin
  perform public.admin_require_super(true);
  if p_user = auth.uid() then raise exception 'Another Super Admin has to reset your authenticator'; end if;
  if not exists (select 1 from public.admin_members where user_id = p_user) then raise exception 'Administrator not found'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  delete from auth.mfa_factors where user_id = p_user; get diagnostics n = row_count;
  update public.admin_sessions set ended_at = now(), end_reason = 'authenticator reset' where user_id = p_user and ended_at is null;
  delete from auth.sessions where user_id = p_user;
  select email into em from auth.users where id = p_user;
  perform public.admin_audit_write('admin.reset_mfa', 'user', p_user::text, jsonb_build_object('factors', n), null, p_reason);
  perform public.security_alert('mfa_reset', p_user, em, 'Authenticator reset by a Super Admin: ' || trim(p_reason));
end $$;

create or replace function public.admin_set_mfa_required(p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  if p_on and not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status::text = 'verified') then
    raise exception 'Set up your own authenticator first, so turning this on can''t lock you out';
  end if;
  update public.pilot_settings set value = case when p_on then 'true' else 'false' end where key = 'admin_mfa_required';
end $$;

create or replace function public.admin_alert_ack(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(false);
  update public.security_alerts set ack_at = now(), ack_by = auth.uid() where id = p_id and ack_at is null;
end $$;

-- 9. Security Center data (Super Admin only).
create or replace function public.admin_security_center() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare sid uuid := public.jwt_session();
begin
  perform public.admin_require_super(false);
  return jsonb_build_object(
    'me', auth.uid(), 'fresh', public.admin_is_fresh(),
    'mfa_required', coalesce((select value from public.pilot_settings where key = 'admin_mfa_required'), 'false') = 'true',
    'my_factors', (select count(*) from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'name', p.full_name, 'role', m.role,
        'permissions', case when m.role = 'super_admin' then array['accounts','billing','content','support'] else m.permissions end,
        'status', m.status, 'verified', u.email_confirmed_at is not null, 'last_sign_in', u.last_sign_in_at, 'since', m.created_at,
        'revoke_reason', m.revoke_reason,
        'factors', (select count(*) from auth.mfa_factors f where f.user_id = m.user_id and f.status::text = 'verified'),
        'blocked', coalesce(c.blocked, false))
      order by m.status, m.role <> 'super_admin', u.email)
      from public.admin_members m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id
      left join public.account_controls c on c.user_id = m.user_id), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'created_at', i.created_at,
        'expires_at', i.expires_at, 'state', case when i.accepted_at is not null then 'accepted' when i.revoked_at is not null then 'revoked'
          when i.expires_at < now() then 'expired' else 'open' end) order by i.created_at desc)
      from (select * from public.admin_invites order by created_at desc limit 30) i), '[]'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'email', u.email, 'created_at', s.created_at,
        'active_at', coalesce(a.last_seen, s.refreshed_at, s.updated_at, s.created_at), 'ip', host(s.ip), 'agent', left(s.user_agent, 160),
        'aal', s.aal::text, 'admin', a.session_id is not null and a.ended_at is null, 'locked', coalesce(a.locked, false), 'current', s.id = sid)
      order by coalesce(a.last_seen, s.refreshed_at, s.updated_at, s.created_at) desc)
      from auth.sessions s join public.admin_members m on m.user_id = s.user_id and m.status = 'active' join auth.users u on u.id = s.user_id
      left join public.admin_sessions a on a.session_id = s.id), '[]'),
    'logins', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' order by e.at desc) from (select * from public.admin_login_events order by at desc limit 60) e), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.ack_at is not null, a.at desc) from (select * from public.security_alerts order by at desc limit 60) a), '[]')
  );
end $$;

create or replace function public.admin_audit_list(p_search text, p_limit int) returns setof public.admin_audit
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_super(false);
  return query select * from public.admin_audit a
  where coalesce(trim(p_search), '') = '' or a.action ilike '%' || trim(p_search) || '%' or a.admin_email ilike '%' || trim(p_search) || '%'
    or a.target_id ilike '%' || trim(p_search) || '%' or a.target_type ilike '%' || trim(p_search) || '%'
  order by a.at desc limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

-- 10. Break-glass recovery when the last Super Admin has lost their authenticator. No app role can run this:
-- only the Supabase project owner, from the dashboard SQL editor. It is written to the audit log.
create or replace function public.emergency_admin_recovery(p_email text, p_reason text) returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid; n int;
begin
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Give a reason (at least 10 characters)'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if uid is null then raise exception 'No verified account with that email'; end if;
  insert into public.admin_members (user_id, role, permissions, status) values (uid, 'super_admin', public.admin_role_perms('super_admin'), 'active')
  on conflict (user_id) do update set role = 'super_admin', status = 'active', revoked_at = null, revoked_by = null, revoke_reason = null;
  delete from auth.mfa_factors where user_id = uid; get diagnostics n = row_count;
  update public.admin_sessions set ended_at = now(), end_reason = 'emergency recovery' where user_id = uid and ended_at is null;
  delete from auth.sessions where user_id = uid;
  insert into public.admin_audit (admin_id, admin_email, action, target_type, target_id, after, reason)
  values (null, 'EMERGENCY (project owner)', 'admin.emergency_recovery', 'user', uid::text, jsonb_build_object('factors_removed', n), trim(p_reason));
  perform public.security_alert('emergency_recovery', uid, p_email, 'Emergency recovery run from the Supabase dashboard: ' || trim(p_reason));
  return 'Recovered. Sign in at /mavs-admin/login and set up a new authenticator.';
end $$;

-- 11. Old path that could grant admin through a pilot invite: admins now come only from admin invites.
do $$ declare d text; begin
  d := pg_get_functiondef('public.accept_pilot_invite()'::regprocedure);
  if position('insert into public.pilot_admins (user_id) values (new.id) on conflict do nothing;' in d) = 0 then raise exception 'accept_pilot_invite changed; review'; end if;
  d := replace(d, 'insert into public.pilot_admins (user_id) values (new.id) on conflict do nothing;', 'null; -- admin rights come only from admin invites');
  execute d;
end $$;

-- 12. Existing admin functions now check the specific permission; sensitive ones also need a fresh sign-in.
create or replace function public.admin_account_guard_fresh(p_user uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_account_guard(p_user);
  if not public.admin_is_fresh() then raise exception 'REAUTH_REQUIRED: confirm it''s you to continue'; end if;
end $$;

do $$
declare r record; d text; d0 text; perm text;
  content text[] := array['admin_media_remove','admin_media_save','admin_move','admin_question_remove','admin_question_save','admin_quiz_ensure','admin_quiz_get',
    'admin_quiz_list','admin_quiz_results','admin_quiz_settings','admin_quiz_status','admin_requirement_remove','admin_requirement_save','admin_section_remove',
    'admin_section_save','admin_tech_history','admin_gear_bank','admin_import_positions','admin_save_department','admin_save_gear','admin_save_gear_question',
    'admin_save_position','admin_set_position_active','quiz_bank','admin_resolve_review'];
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and p.proname in (select unnest(content) union all select unnest(array['admin_account_guard','admin_account_update','admin_accounts',
               'admin_set_auto_approve','admin_set_plan','admin_account_block','admin_account_suspend','admin_account_approval'])) loop
    d0 := pg_get_functiondef(r.oid); d := d0;
    perm := case when r.proname = any(content) then 'content' when r.proname = 'admin_set_plan' then 'billing' else 'accounts' end;
    if r.proname = 'admin_accounts' then
      d := replace(d, 'public.admin_require()', 'public.admin_require_any(array[''accounts'',''billing'',''support''])');
    elsif r.proname in ('admin_account_block', 'admin_account_suspend', 'admin_account_approval') then
      d := replace(d, 'public.admin_account_guard(', 'public.admin_account_guard_fresh(');
    elsif r.proname in ('admin_set_plan', 'admin_set_auto_approve') then
      d := replace(d, 'public.admin_require()', format('public.admin_require_fresh(%L)', perm));
    else
      d := replace(replace(d, 'public.admin_require()', format('public.admin_require(%L)', perm)), 'public.is_pilot_admin()', format('public.admin_can(%L)', perm));
    end if;
    if d <> d0 then execute d; end if;
  end loop;
end $$;

-- 13. Audit every change an administrator makes to these tables (before and after, secrets removed).
create or replace function public.audit_admin_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare b jsonb; a jsonb; j jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_members where user_id = auth.uid() and status = 'active') then return coalesce(new, old); end if;
  b := case when tg_op <> 'INSERT' then public.audit_clean(to_jsonb(old)) end;
  a := case when tg_op <> 'DELETE' then public.audit_clean(to_jsonb(new)) end;
  if tg_op = 'UPDATE' and (b - 'updated_at') = (a - 'updated_at') then return new; end if;
  j := coalesce(a, b);
  perform public.admin_audit_write(lower(tg_op) || ' ' || tg_table_name, tg_table_name,
    coalesce(j ->> 'id', j ->> 'user_id', j ->> 'key', j ->> 'position_id', j ->> 'payer_id'), b, a, nullif(current_setting('mavs.reason', true), ''));
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['account_controls','sandbox_plans','pilot_settings','av_departments','av_positions','quizzes','quiz_questions',
    'study_sections','study_media','evaluation_requirements','gear_items','gear_questions','admin_members','admin_invites'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
  execute 'create trigger audit_admin_change after update on public.profiles for each row execute function public.audit_admin_change()';
  execute 'create trigger audit_admin_change after update on public.orgs for each row execute function public.audit_admin_change()';
end $$;

-- Reasons given for blocking and suspending land in the audit record.
do $$ declare r record; d text; begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('admin_account_block', 'admin_account_suspend') loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, 'public.admin_account_guard_fresh(p_user);', 'public.admin_account_guard_fresh(p_user); perform set_config(''mavs.reason'', coalesce(p_reason, ''''), true);');
    execute d;
  end loop;
end $$;

-- 14. Grants: app roles call functions only. Internal helpers are not callable from the API.
revoke execute on function public.admin_audit_write(text,text,text,jsonb,jsonb,text), public.security_alert(text,uuid,text,text),
  public.emergency_admin_recovery(text,text), public.audit_admin_change(), public.admin_members_guard(), public.admin_auth_change_alert(),
  public.admin_audit_immutable() from public, anon, authenticated;
revoke execute on function public.admin_login_locked_until(text,text), public.admin_login_failed(text,text,text,text), public.admin_invite_info(text),
  public.admin_invite_register(text,text) from public;
grant execute on function public.admin_login_locked_until(text,text), public.admin_login_failed(text,text,text,text), public.admin_invite_info(text),
  public.admin_invite_register(text,text) to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['admin_session_state()','admin_can(text)','admin_require(text)','admin_require_any(text[])','admin_is_fresh(integer)',
    'admin_require_fresh(text)','admin_is_super()','admin_require_super(boolean)','admin_gate()','admin_session_start()','my_admin()',
    'admin_invite(text,text,text[])','admin_invite_revoke(uuid)','admin_claim_invite(text)','admin_set_member(uuid,text,text[])','admin_revoke(uuid,text)',
    'admin_restore(uuid)','admin_end_session(uuid)','admin_sign_out_all(uuid)','admin_reset_mfa(uuid,text)','admin_set_mfa_required(boolean)',
    'admin_alert_ack(bigint)','admin_security_center()','admin_audit_list(text,integer)','admin_account_guard_fresh(uuid)','jwt_session()','admin_role_perms(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 15. Bootstrap: a one-time Super Admin setup link for the platform owner (token given to him directly; only its hash is here).
insert into public.admin_invites (email, role, permissions, token_hash, created_by, expires_at)
values (null, 'super_admin', array['accounts','billing','content','support'],
        '425c9977f5834c1bc8de6217d9a1cb5f77bb8fbd5aa033936428e3456be9ed66',
        (select user_id from public.admin_members where role = 'super_admin' limit 1), now() + interval '14 days');
