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

-- Stub pg_cron in disposable PostgreSQL. The production migration uses Supabase pg_cron.
create schema cron;
create table cron.test_jobs(name text primary key, schedule text, command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$
begin insert into cron.test_jobs values($1,$2,$3); return 1; end $$;
create function cron.unschedule(text) returns boolean language plpgsql as $$
begin delete from cron.test_jobs where name = $1; return found; end $$;
\ir ../../supabase/migrations/20270102080000_email_studio.sql
do $$ begin
  if not exists(select 1 from cron.test_jobs where name = 'mavs-email-studio-publish' and schedule = '* * * * *') then
    raise exception 'Publishing cron missing'; end if;
end $$;
select set_config('test.studio_design', '{"background":"#f4f2f7","surface":"#ffffff","header":"#0d0b14","headerText":"#ece9f5","text":"#1d1a24","muted":"#6b6575","button":"#7a12c9","footer":"#ffffff","font":"sans","align":"left","width":560,"radius":6,"logoSize":28,"showName":true,"logoUrl":"","bannerUrl":"","bannerAlt":"","footerNote":""}', true);
do $$ begin
  if has_function_privilege('authenticated','public.email_studio_test_design(text)','execute') then raise exception 'Test snapshot exposed'; end if;
  if has_table_privilege('authenticated','public.email_studio_assets','select') then raise exception 'Asset table exposed'; end if;
  if (select count(*) from public.email_studio_history) <> 2 then raise exception 'History backfill missing'; end if;
end $$;
set local role authenticated;
do $$
declare d jsonb := current_setting('test.studio_design')::jsonb; draft uuid;
begin
  draft := public.admin_studio_save_draft('global',1,d,null);
  perform public.admin_studio_publish(draft);
  if public.admin_studio_state() -> 'versions' ->> 'global' <> '2' then raise exception 'Publish failed'; end if;
  begin perform public.admin_studio_save_draft('global',1,d,null); raise exception 'Expected conflict';
  exception when others then if sqlerrm <> 'Design changed. Reload and try again.' then raise; end if; end;
  begin perform public.admin_studio_save_draft('global',2,d || '{"blocks":[]}',null); raise exception 'Expected block rejection';
  exception when others then if sqlerrm <> 'Invalid blocks' then raise; end if; end;
  perform public.admin_studio_save_draft('global',2,d,now() + interval '1 hour');
  begin perform public.admin_studio_save_draft('global',2,d,now() + interval '2 hours'); raise exception 'Expected schedule conflict';
  exception when others then if sqlerrm <> 'Cancel the existing schedule first' then raise; end if; end;
end $$;
reset role;
update public.email_studio_drafts set publish_at = now() - interval '1 minute' where status = 'scheduled';
set local role service_role;
select public.email_design_worker();
reset role;
do $$ begin
  if (select version from public.email_design_settings where scope = 'global') <> 3 then raise exception 'Scheduled publish failed'; end if;
  if (select count(*) from public.email_studio_history where scope = 'global') <> 3 then raise exception 'History missing'; end if;
end $$;
set local role authenticated;
select public.admin_studio_save_draft('global',3,current_setting('test.studio_design')::jsonb,now() + interval '1 hour');
select public.admin_email_design_save('global',3,current_setting('test.studio_design')::jsonb);
reset role;
update public.email_studio_drafts set publish_at = now() - interval '1 minute' where status = 'scheduled';
set local role service_role;
select public.email_design_worker();
reset role;
do $$ begin
  if (select version from public.email_design_settings where scope = 'global') <> 4 then raise exception 'Stale schedule overwrote current design'; end if;
  if not exists(select 1 from public.email_studio_drafts where status = 'conflict') then raise exception 'Conflict not recorded'; end if;
end $$;
\ir ../../supabase/rollback/20270102080000_email_studio_rollback.sql
do $$ begin
  if to_regclass('public.email_studio_history') is not null then raise exception 'Studio rollback failed'; end if;
end $$;
\ir ../../supabase/rollback/20270102070000_email_design_rollback.sql
rollback;
