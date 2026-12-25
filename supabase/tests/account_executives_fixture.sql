-- Fictional accounts for supabase/tests/account_executives_check.sql. DISPOSABLE LOCAL SUPABASE ONLY.
-- Not run on its own: the check includes it inside its own transaction, after its safety guard, so every row
-- created here is rolled back with the check. No password, key or working sign-in factor is created.
-- Accounts (all @example.test):
--   ae.super@  Super Admin who grants and revokes        ae.staff@   internal staff member who becomes the AE
--   ae.user@   ordinary member (no admin, no staff)       ae.client1@ / ae.client2@  approved client accounts
do $fixture$
-- PL/pgSQL variables are v_-prefixed and every column reference is alias-qualified, so no name can resolve to both a
-- variable and a column (plpgsql.variable_conflict = error rejects that at run time).
declare v_key text; v_uid uuid;
begin
  if to_regclass('pg_temp.ae_check_guard') is null then
    raise exception 'FIXTURE: run only through supabase/tests/account_executives_check.sql';
  end if;
  if exists (select 1 from auth.users au where au.email like 'ae.%@example.test') then
    raise exception 'FIXTURE: ae.*@example.test accounts already exist; use a fresh disposable stack';
  end if;
  create temp table ae_fx (k text primary key, id uuid not null) on commit drop;

  foreach v_key in array array['super','staff','user','client1','client2'] loop
    v_uid := gen_random_uuid();
    -- The sign-up gate requires an invite; the accept trigger then creates the profile, and the profile trigger the controls row.
    -- pilot_invites_check needs an org, a labor company, platform_admin or independent: these are independent sign-ups,
    -- as the product creates them (no company membership). Admin rights come only from admin_members below.
    insert into public.pilot_invites (email, full_name, independent) values ('ae.' || v_key || '@example.test', 'AE Check ' || initcap(v_key), true);
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', 'ae.' || v_key || '@example.test', now(),
              '{"provider":"email","providers":["email"]}', '{}', now(), now());
    if not exists (select 1 from public.profiles p where p.id = v_uid) then raise exception 'FIXTURE: no profile created for %', v_key; end if;
    if not exists (select 1 from public.account_controls ac where ac.user_id = v_uid) then raise exception 'FIXTURE: no account_controls row for %', v_key; end if;
    insert into ae_fx (k, id) values (v_key, v_uid);
  end loop;

  -- Everyone approved and active. Only the staff member is internal staff.
  update public.account_controls c set approval = 'approved', blocked = false, suspended_until = null, internal_staff = (f.k = 'staff')
    from ae_fx f where c.user_id = f.id;
  -- The Super Admin. If this stack requires an authenticator for admins, add a placeholder verified factor so the
  -- admin session can start at AAL2 (the check's sessions are synthetic; nothing can sign in with this).
  insert into public.admin_members (user_id, role, permissions, status) select f.id, 'super_admin', '{}', 'active' from ae_fx f where f.k = 'super';
  if coalesce((select ps.value from public.pilot_settings ps where ps.key = 'admin_mfa_required'), 'false') = 'true' then
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
      select gen_random_uuid(), f.id, 'ae check placeholder', 'totp', 'verified', now(), now(), 'not-a-secret' from ae_fx f where f.k = 'super';
  end if;

  -- Sanity: the roles the check relies on.
  if public.account_category((select f.id from ae_fx f where f.k = 'staff')) <> 'internal' then raise exception 'FIXTURE: staff is not internal'; end if;
  if not public.ae_eligible((select f.id from ae_fx f where f.k = 'staff')) then raise exception 'FIXTURE: staff is not AE-eligible'; end if;
  if public.ae_eligible((select f.id from ae_fx f where f.k = 'user')) then raise exception 'FIXTURE: ordinary user is AE-eligible'; end if;
  if not (public.ae_client((select f.id from ae_fx f where f.k = 'client1')) and public.ae_client((select f.id from ae_fx f where f.k = 'client2'))) then
    raise exception 'FIXTURE: clients are not assignable';
  end if;
  if public.ae_client((select f.id from ae_fx f where f.k = 'super')) then raise exception 'FIXTURE: Super Admin is assignable as a client'; end if;
end $fixture$;
