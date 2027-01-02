-- Super admin help for people stuck at email verification (owner request, 2027-01-02).
--   * admin_email_status(): which accounts are verified (Accounts or Support permission).
--   * admin_mark_email_verified(): Super Admin only, fresh sign-in, reason required, audited. Same effect as the person
--     finishing verification themselves: company access applied, every open session of that account signed out.
--   * admin_password_reset_target(): the address a reset link goes to (Accounts permission, fresh sign-in, audited). The app
--     sends the email; no one sees or sets the password.
-- Rollback: supabase/rollback/20270102123000_admin_mark_email_verified_rollback.sql
alter table public.email_verifications drop constraint email_verifications_method_check;
alter table public.email_verifications add constraint email_verifications_method_check
  check (method in ('confirmed_before_change', 'code_and_password', 'link_no_password', 'reset_and_password', 'admin_confirmed'));

create function public.admin_email_status() returns table (user_id uuid, verified boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['accounts','support']);
  return query select p.id, public.user_email_verified(p.id) from public.profiles p;
end $$;

create function public.admin_mark_email_verified(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  perform public.admin_account_guard_fresh(p_user);
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say how you know this is their email'; end if;
  if public.user_email_verified(p_user) then raise exception 'This email is already verified'; end if;
  -- Without this the sign-in service would still refuse their password.
  update auth.users set email_confirmed_at = now() where id = p_user and email_confirmed_at is null;
  perform public.finish_verification(p_user, 'admin_confirmed');
  perform public.admin_audit_write('account.email_verified', 'user', p_user::text, jsonb_build_object('verified', false),
    jsonb_build_object('verified', true, 'method', 'admin_confirmed'), left(trim(p_reason), 400));
end $$;

create function public.admin_password_reset_target(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare em text;
begin
  perform public.admin_account_guard_fresh(p_user);
  select u.email into em from auth.users u where u.id = p_user;
  if em is null then raise exception 'Account not found'; end if;
  perform public.admin_audit_write('account.password_reset_sent', 'user', p_user::text, null, null, null);
  return em;
end $$;

revoke all on function public.admin_email_status(), public.admin_mark_email_verified(uuid, text), public.admin_password_reset_target(uuid) from public, anon, authenticated;
grant execute on function public.admin_email_status(), public.admin_mark_email_verified(uuid, text), public.admin_password_reset_target(uuid) to authenticated;
