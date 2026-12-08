-- Rollback for 20261208140000_support_moderation (Supabase SQL editor, project owner). Restores open_gigs, list_classes, av_directory.
begin;
do $$ declare r record; begin for r in select def from public.rollback_platform_p9 loop execute r.def; end loop; end $$;
drop policy if exists gigs_moderation on public.gigs;
drop policy if exists jobs_moderation on public.jobs;
drop policy if exists classes_moderation on public.classes;
drop policy if exists posts_moderation on public.posts;
drop trigger if exists audit_admin_change on public.moderation_actions;
drop function if exists public.support_target_label(text,uuid), public.support_notify_member(uuid,text), public.support_create(text,text,text,text,uuid),
  public.my_tickets(), public.my_ticket(uuid), public.support_reply(uuid,text), public.support_close(uuid), public.admin_tickets(), public.admin_assignees(),
  public.admin_ticket_get(uuid), public.admin_ticket_update(uuid,text,text,uuid), public.admin_ticket_reply(uuid,text,boolean,text), public.admin_listings(),
  public.admin_moderate(text,uuid,boolean,text,uuid);
alter table public.support_tickets rename to support_tickets_archive;
alter table public.support_messages rename to support_messages_archive;
alter table public.support_events rename to support_events_archive;
alter table public.moderation_actions rename to moderation_actions_archive;
-- moderated_* columns are left in place (harmless once the policies and function checks are gone).
drop table public.rollback_platform_p9;
commit;
