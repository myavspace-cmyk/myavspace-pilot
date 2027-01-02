-- Run only against an empty, disposable PostgreSQL database. Everything is rolled back.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create table public.email_types(key text primary key, managed_by text);
insert into public.email_types values ('signup_admin','app'), ('auth_confirm','auth');
create table public.test_email_audit(action text);
create function public.admin_require_super(fresh boolean) returns void language plpgsql as $$
begin
  if current_setting('test.super', true) is distinct from 'yes' then raise exception 'Super Admin required'; end if;
  if fresh and current_setting('test.fresh', true) is distinct from 'yes' then raise exception 'Fresh sign-in required'; end if;
end $$;
create function public.admin_require(permission text) returns void language plpgsql as $$
begin
  if current_setting('test.super', true) is distinct from 'yes' then raise exception 'Permission required'; end if;
end $$;
create function public.admin_audit_write(a text, b text, c text, d jsonb, e jsonb, f text) returns void language sql as $$
  insert into public.test_email_audit values (a)
$$;
\ir ../../supabase/migrations/20270102070000_email_design.sql
do $$ begin
  if has_table_privilege('authenticated','public.email_design_settings','select') then raise exception 'Direct table access'; end if;
  if has_function_privilege('authenticated','public.email_design_worker()','execute') then raise exception 'Worker exposed'; end if;
  if has_function_privilege('anon','public.admin_email_design_save(text,bigint,jsonb)','execute') then raise exception 'Anonymous save exposed'; end if;
  if not has_function_privilege('service_role','public.email_design_worker()','execute') then raise exception 'Worker inaccessible'; end if;
end $$;
set local role authenticated;
do $$ begin
  begin perform public.admin_email_design_get(); raise exception 'Expected permission denial';
  exception when others then if sqlerrm <> 'Super Admin required' then raise; end if; end;
end $$;
set local test.super = 'yes';
do $$ begin
  begin perform public.admin_email_design_save('global',0,null); raise exception 'Expected fresh sign-in denial';
  exception when others then if sqlerrm <> 'Fresh sign-in required' then raise; end if; end;
end $$;
set local test.fresh = 'yes';
do $$
declare d jsonb := '{"background":"#f4f2f7","surface":"#ffffff","header":"#0d0b14","headerText":"#ece9f5","text":"#1d1a24","muted":"#6b6575","button":"#7a12c9","footer":"#ffffff","font":"sans","align":"left","width":560,"radius":6,"logoSize":28,"showName":true,"logoUrl":"","bannerUrl":"","bannerAlt":"","footerNote":""}';
begin
  perform public.admin_email_design_save('global',0,d);
  if public.admin_email_design_get() -> 'versions' ->> 'global' <> '1' then raise exception 'Version not saved'; end if;
  begin perform public.admin_email_design_save('global',0,d); raise exception 'Expected version conflict';
  exception when others then if sqlerrm <> 'Design changed. Reload and try again.' then raise; end if; end;
  begin perform public.admin_email_design_save('auth_confirm',0,d); raise exception 'Expected template rejection';
  exception when others then if sqlerrm <> 'Unknown email template' then raise; end if; end;
  begin perform public.admin_email_design_save('signup_admin',0,d || '{"button":"red;bad"}'); raise exception 'Expected color rejection';
  exception when others then if sqlerrm <> 'Invalid color' then raise; end if; end;
  perform public.admin_email_design_save('signup_admin',0,d);
  perform public.admin_email_design_save('signup_admin',1,null);
end $$;
reset role;
set local role service_role;
do $$ begin
  if public.email_design_worker() ? 'signup_admin' then raise exception 'Reset override still active'; end if;
  if not (public.email_design_worker() ? 'global') then raise exception 'Missing global design'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.test_email_audit) <> 3 then raise exception 'Audit count incorrect'; end if;
end $$;
\ir ../../supabase/rollback/20270102070000_email_design_rollback.sql
do $$ begin
  if to_regclass('public.email_design_settings') is not null then raise exception 'Rollback failed'; end if;
end $$;
rollback;
