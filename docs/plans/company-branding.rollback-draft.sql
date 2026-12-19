-- Company branding, D4 revision 2: ROLLBACK DRAFT, NOT APPLIED, NOT YET EXECUTED ANYWHERE; needs separate database
-- approval. Not a routine step: the first response to any problem is switching company_branding off in the app, or
-- the database switch (update public.org_branding_switch set enabled = false, changed_at = now() where only_row;).
--
-- What this does, in one transaction:
--  1. contains: turns the database switch off first, so every read and save stops at once;
--  2. removes every way in: drops the read and save functions and revokes every privilege on the tables;
--  3. keeps the data: company colours, slogans, logos and their version numbers stay in place, unreadable by any
--     client. There are no Storage files or signed URLs to clean up (revision 2 uses none).
--  4. checks the result before committing.
-- Safe to run more than once (each step is idempotent). Re-applying company-branding.migration-draft.sql afterwards
-- restores the functions on the kept data with branding still switched off.
-- Deleting the data itself (dropping the tables and org_logo_check) is deliberately not part of rollback; it would be
-- a separate, explicitly approved step.
begin;
do $pre$ begin
  if obj_description(to_regclass('public.org_branding'), 'pg_class') is distinct from 'mavs:d4:rev2'
     or obj_description(to_regclass('public.org_branding_switch'), 'pg_class') is distinct from 'mavs:d4:rev2'
    then raise exception 'PREFLIGHT: the D4 revision 2 tables are not present; nothing to roll back'; end if;
end $pre$;

-- 1. Contain.
update public.org_branding_switch set enabled = false, changed_at = now() where only_row;

-- 2. Remove every way in.
drop function if exists public.set_org_branding(uuid, bigint, text, text, bytea, boolean);
drop function if exists public.get_org_logo(uuid, bigint);
drop function if exists public.get_org_branding(uuid);
drop function if exists public.org_branding_available();
drop function if exists public.org_branding_on();
revoke all on public.org_branding, public.org_branding_switch from public, anon, authenticated, service_role;
-- org_logo_check stays (the table's check constraint uses it): pure validation, no data access, no client can run it.
revoke all on function public.org_logo_check(bytea) from public, anon, authenticated, service_role;

-- 4. Verify containment and that the data is still there.
do $post$ begin
  if to_regprocedure('public.set_org_branding(uuid,bigint,text,text,bytea,boolean)') is not null
     or to_regprocedure('public.get_org_branding(uuid)') is not null or to_regprocedure('public.get_org_logo(uuid,bigint)') is not null
     or to_regprocedure('public.org_branding_on()') is not null or to_regprocedure('public.org_branding_available()') is not null
    then raise exception 'POSTCHECK: a branding function is still present'; end if;
  if exists (select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
             where c.oid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass) and a.grantee <> c.relowner)
     or exists (select 1 from pg_attribute t where t.attrelid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass)
             and t.attnum > 0 and t.attacl is not null and cardinality(t.attacl) > 0)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('org_branding', 'org_branding_switch'))
     or exists (select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid = 'public.org_logo_check(bytea)'::regprocedure and a.grantee <> p.proowner)
    then raise exception 'POSTCHECK: a client role can still reach company branding'; end if;
  if (select enabled from public.org_branding_switch where only_row) is not false
    then raise exception 'POSTCHECK: branding is not switched off'; end if;
end $post$;
commit;
