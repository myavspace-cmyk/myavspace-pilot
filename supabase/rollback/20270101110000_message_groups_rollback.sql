-- Rollback for 20270101110000_message_groups. Run by hand only, after Geovani approves.
-- Turn the message_groups switch off first. Every group, membership, message and group rule is lost. Uploaded files are
-- removed in the Supabase dashboard (empty, then delete the group-photos bucket): storage refuses deletes from SQL.
begin;
drop policy group_photos_insert on storage.objects;
drop policy group_photos_select on storage.objects;
drop function public.my_groups(), public.my_group(uuid), public.my_group_messages(uuid, bigint), public.msg_group_create(text, text, text), public.msg_group_save(uuid, jsonb),
  public.msg_group_invite(uuid, text), public.msg_group_preview(text), public.msg_group_join(text), public.msg_group_member(uuid, uuid, text, text, text), public.msg_group_post(uuid, text, text),
  public.msg_group_unpost(bigint), public.msg_group_me(uuid, text), public.msg_group_report(bigint, text), public.msg_photo_add(text), public.msg_photo_see(text), public.msg_own_photo(uuid, text),
  public.admin_groups(), public.admin_group_rules_save(jsonb), public.admin_group_pause(uuid, boolean, text), public.msg_super(boolean), public.msg_may(uuid, text), public.msg_role(uuid);
drop function public.msg_lock(uuid), public.msg_ready();
drop table public.msg_group_messages, public.msg_group_members, public.msg_groups, public.msg_group_rules;
commit;
