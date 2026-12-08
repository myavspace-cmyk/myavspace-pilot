-- Rollback for 20261208100000_communications (Supabase SQL editor, project owner).
begin;
do $$ declare r record; begin for r in select def from public.rollback_platform_p7 loop execute r.def; end loop; end $$;  -- restores run_due_admin_jobs
drop trigger if exists audit_admin_change on public.comm_messages;
drop trigger if exists audit_admin_change on public.comm_templates;
drop function if exists public.comm_audience(jsonb), public.comm_reach(uuid,text,text,text), public.comm_is_everyone(jsonb), public.admin_comm_preview(jsonb,text,text[]),
  public.comm_check(jsonb), public.admin_comm_save(uuid,jsonb), public.admin_comm_test(uuid), public.comm_send(uuid), public.admin_comm_submit(uuid,integer),
  public.admin_comm_review(uuid,boolean,text), public.admin_comm_cancel(uuid), public.admin_comm_copy(uuid), public.admin_comm_template_save(uuid,jsonb),
  public.comm_stats(uuid), public.admin_comms(), public.admin_comm_get(uuid), public.my_messages(), public.my_message(bigint), public.my_comm_prefs(),
  public.set_comm_prefs(boolean,boolean), public.comm_unsubscribe(text), public.run_due_comms();
alter table public.comm_deliveries rename to comm_deliveries_archive;
alter table public.comm_messages rename to comm_messages_archive;
alter table public.comm_templates rename to comm_templates_archive;
alter table public.comm_prefs rename to comm_prefs_archive;
delete from public.pilot_settings where key in ('email_provider','comm_approval_threshold');
drop table public.rollback_platform_p7;
commit;
