-- Company branding, D4 revision 3: ROLLBACK DRAFT, NOT APPLIED, NOT YET EXECUTED ANYWHERE; needs separate database
-- approval. Not a routine step: the first response to any problem is switching company_branding off in the app, or
-- the database switch (update public.org_branding_switch set enabled = false, changed_at = now() where only_row;).
--
-- What this does, in one transaction:
--  1. contains: turns the database switch off first, so every read and save stops at once;
--  2. removes every way in: drops the read and save functions and revokes every privilege on the tables;
--  3. keeps the data: company colours, slogans, logo pixels and their version numbers stay in place (with the table's
--     pixel constraint), unreadable by any client. There are no Storage files or signed URLs to clean up;
--  4. checks the result before committing.
-- Safe to run more than once (each step is idempotent). Re-applying company-branding.migration-draft.sql afterwards
-- restores the functions on the kept data with branding still switched off.
-- Deleting the data itself (dropping the tables) is deliberately not part of rollback; it would be a separate,
-- explicitly approved step.
begin;
do $pre$ begin
  if obj_description(to_regclass('public.org_branding'), 'pg_class') is distinct from 'mavs:d4:rev3'
     or obj_description(to_regclass('public.org_branding_switch'), 'pg_class') is distinct from 'mavs:d4:rev3'
    then raise exception 'PREFLIGHT: the D4 revision 3 tables are not present; nothing to roll back'; end if;
end $pre$;

-- 1. Contain.
update public.org_branding_switch set enabled = false, changed_at = now() where only_row;

-- 2. Remove every way in.
drop function if exists public.set_org_branding(uuid, bigint, text, text, bytea, integer, integer, boolean);
drop function if exists public.get_org_logo(uuid, bigint);
drop function if exists public.get_org_branding(uuid);
drop function if exists public.org_branding_available();
drop function if exists public.org_branding_on();
revoke all on public.org_branding, public.org_branding_switch from public, anon, authenticated, service_role;

-- 4. Verify containment and that nothing can reach the data.
do $post$ begin
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('set_org_branding', 'get_org_branding', 'get_org_logo', 'org_branding_on', 'org_branding_available', 'org_logo_check'))
    then raise exception 'POSTCHECK: a branding function is still present'; end if;
  if exists (select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
             where c.oid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass) and a.grantee <> c.relowner)
     or exists (select 1 from pg_attribute t where t.attrelid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass)
             and t.attnum > 0 and t.attacl is not null and cardinality(t.attacl) > 0)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('org_branding', 'org_branding_switch'))
    then raise exception 'POSTCHECK: a client role can still reach company branding'; end if;
  if (select enabled from public.org_branding_switch where only_row) is not false
    then raise exception 'POSTCHECK: branding is not switched off'; end if;
end $post$;
commit;
