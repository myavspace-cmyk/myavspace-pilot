-- Rollback for 20261207220000_platform_accounts_memberships (run in the Supabase SQL editor as project owner).
-- Restores the original functions and removes the plan catalog, batches and membership tools. Existing plan records keep
-- plan, status and dates; the added columns are dropped. Membership history and batches are kept, renamed to *_archive.
begin;
select cron.unschedule('mavs-admin-due-jobs');
drop trigger if exists account_approval_on_membership on public.memberships;
drop trigger if exists sandbox_plans_lock_price on public.sandbox_plans;
do $$ declare t text; begin
  foreach t in array array['plans','plan_price_changes','membership_grants','admin_batches'] loop
    execute format('drop trigger if exists audit_admin_change on public.%I', t);
  end loop;
end $$;
drop function if exists public.choose_sandbox_plan(text, text);
drop function if exists public.plan_catalog();
do $$ declare r record; begin for r in select def from public.rollback_platform_p3 loop execute r.def; end loop; end $$;
update public.admin_members set permissions = array(select p from unnest(permissions) p where p in ('accounts','billing','content','support'));
alter table public.admin_members drop constraint admin_members_permissions_check;
alter table public.admin_members add constraint admin_members_permissions_check check (permissions <@ array['accounts','billing','content','support']::text[]);
update public.sandbox_plans set status = 'active' where status = 'paused';
alter table public.sandbox_plans drop constraint sandbox_plans_status_check;
alter table public.sandbox_plans add constraint sandbox_plans_status_check check (status in ('trial','active','canceled','expired'));
alter table public.sandbox_plans drop column billing_interval, drop column auto_renew, drop column locked_price, drop column locked_pct, drop column price_locked,
  drop column comp_until, drop column discount_pct, drop column discount_amount, drop column discount_until, drop column fee_waiver_until;
alter table public.membership_history rename to membership_history_archive;
alter table public.admin_batches rename to admin_batches_archive;
drop function if exists public.admin_set_approval_rule(text,text), public.admin_company_verify(uuid,boolean,text), public.admin_companies(), public.admin_plans(),
  public.admin_plan_save(text,boolean,text,text,text,numeric,numeric,numeric,integer,text[],jsonb,boolean,text[],boolean,date,jsonb,integer),
  public.admin_plan_duplicate(text), public.admin_plan_status(text,text), public.admin_plan_schedule_price(text,numeric,numeric,numeric,date,boolean,text),
  public.admin_plan_cancel_price(uuid), public.admin_batch_create(text,text,jsonb,uuid[],text,text,date,boolean), public.admin_batch_submit(uuid,integer),
  public.admin_batch_approve(uuid,integer), public.admin_batch_cancel(uuid), public.admin_batch_get(uuid), public.admin_batches_list(text),
  public.admin_membership_action(uuid,text,jsonb,text,date), public.admin_memberships(), public.admin_membership_history(uuid), public.admin_account_activity(uuid),
  public.admin_log_export(text,integer,jsonb), public.admin_overview(), public.run_due_admin_jobs(), public.batch_release(uuid), public.batch_execute(uuid),
  public.admin_batch_create(text,text,jsonb,uuid[],text,text,date,boolean), public.membership_apply(uuid,text,jsonb,text,uuid,uuid,boolean),
  public.account_apply(uuid,text,jsonb,text,uuid), public.membership_notify(uuid,text,text), public.payer_info(uuid), public.batch_perm(text),
  public.account_approval_on_membership(), public.sandbox_plans_lock_price(), public.account_category(uuid), public.admin_all_perms();
drop function if exists public.batch_apply_one(public.admin_batches_archive, uuid, boolean);
drop function if exists public.membership_monthly(public.sandbox_plans);
drop table public.membership_grants, public.plan_price_changes, public.plans;
alter table public.orgs drop column verified_at, drop column verified_by, drop column verify_note;
delete from public.pilot_settings where key like 'approval\_%';
drop table public.rollback_platform_p3;
commit;
-- Then revert the app commit and redeploy.
