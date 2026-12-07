-- Rollback for 20261207200000_admin_security. Run in the Supabase SQL editor as the project owner.
-- Restores the single "admin" flag (every active admin keeps admin rights), the original function bodies,
-- and removes the roles, admin sessions, MFA enforcement, lockouts, alerts and Security Center.
-- The audit log is kept as a plain table (renamed) so history isn't lost.
begin;

-- Triggers added by the migration.
do $$ declare r record; begin
  for r in select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and t.tgname = 'audit_admin_change' loop
    execute format('drop trigger audit_admin_change on public.%I', r.relname);
  end loop;
end $$;
drop trigger if exists admin_auth_change_alert on auth.users;

-- pilot_admins back to a table with the currently active admins.
drop view if exists public.pilot_admins;
create table public.pilot_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.pilot_admins enable row level security;
grant select on public.pilot_admins to authenticated;
create policy pilot_admins_select on public.pilot_admins for select to authenticated using (user_id = auth.uid());
insert into public.pilot_admins (user_id) select user_id from public.admin_members where status = 'active';

-- Original function bodies (saved by the migration before it changed them).
do $$ declare r record; begin
  for r in select def from public.rollback_admin_security loop execute r.def; end loop;
end $$;

-- New functions.
drop function if exists public.admin_require(text), public.admin_require_any(text[]), public.admin_require_fresh(text), public.admin_require_super(boolean),
  public.admin_can(text), public.admin_is_super(), public.admin_is_fresh(integer), public.admin_gate(), public.admin_session_start(), public.my_admin(),
  public.admin_login_locked_until(text,text), public.admin_login_failed(text,text,text,text), public.admin_invite(text,text,text[]),
  public.admin_invite_revoke(uuid), public.admin_invite_info(text), public.admin_invite_register(text,text), public.admin_claim_invite(text),
  public.admin_set_member(uuid,text,text[]), public.admin_revoke(uuid,text), public.admin_restore(uuid), public.admin_end_session(uuid),
  public.admin_sign_out_all(uuid), public.admin_reset_mfa(uuid,text), public.admin_set_mfa_required(boolean), public.admin_alert_ack(bigint),
  public.admin_security_center(), public.admin_audit_list(text,integer), public.emergency_admin_recovery(text,text), public.admin_account_guard_fresh(uuid),
  public.audit_admin_change(), public.admin_auth_change_alert(), public.security_alert(text,uuid,text,text), public.admin_audit_write(text,text,text,jsonb,jsonb,text);
drop function if exists public.admin_session_state() cascade;

drop table if exists public.admin_sessions, public.admin_invites, public.admin_login_events, public.security_alerts;
drop trigger if exists admin_audit_no_update on public.admin_audit;
drop trigger if exists admin_audit_no_truncate on public.admin_audit;
alter table public.admin_audit rename to admin_audit_archive;
drop table public.admin_members;
drop function if exists public.admin_members_guard(), public.admin_audit_immutable(), public.admin_role_perms(text), public.audit_clean(jsonb), public.jwt_session();
delete from public.pilot_settings where key = 'admin_mfa_required';
drop table public.rollback_admin_security;

commit;
-- Then revert the app commit "MAVS Admin security" on main (git revert) and redeploy.
