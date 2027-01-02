-- Undoes 20270102123803_admin_mark_email_verified. People already marked verified stay verified (relabelled to an older method).
drop function if exists public.admin_email_status(), public.admin_mark_email_verified(uuid, text), public.admin_password_reset_target(uuid);
alter table public.email_verifications drop constraint email_verifications_method_check;
update public.email_verifications set method = 'link_no_password' where method = 'admin_confirmed';
alter table public.email_verifications add constraint email_verifications_method_check
  check (method in ('confirmed_before_change', 'code_and_password', 'link_no_password', 'reset_and_password'));
