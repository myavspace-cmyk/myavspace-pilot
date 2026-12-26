-- Permit a freshly verified Super Admin to grant their own eligible staff account AE access.
-- All existing eligibility, permission, reauthentication and audit checks remain in force.
create or replace function public.ae_set_staff(p_user uuid, p_active boolean, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare old_row jsonb; perms text[] := coalesce(p_permissions, '{}');
begin
  perform public.admin_require_super(true);
  if not public.ae_eligible(p_user) then raise exception 'Choose an approved internal staff member'; end if;
  if not coalesce(perms <@ array['view_accounts','notes','followups','onboarding']::text[],false)
     or array_position(perms,null) is not null or (cardinality(perms)>0 and not ('view_accounts'=any(perms)))
     or (p_active and cardinality(perms)=0) then raise exception 'Invalid permissions'; end if;
  select to_jsonb(s) into old_row from public.ae_staff s where user_id = p_user for update;
  insert into public.ae_staff(user_id,active,permissions) values(p_user,coalesce(p_active,false),perms)
    on conflict(user_id) do update set active=excluded.active,permissions=excluded.permissions,updated_at=now();
  perform public.admin_audit_write('ae.staff', 'user', p_user::text, old_row,
    jsonb_build_object('active',p_active,'permissions',perms), null);
end $$;
