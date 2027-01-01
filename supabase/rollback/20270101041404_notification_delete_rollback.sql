-- Rollback for 20270101041404_notification_delete. Run by hand only, after Geovani approves.
-- Notifications people deleted become visible again (marked read).
begin;
drop function public.remove_notification(uuid);
alter policy notifications_select on public.notifications using (user_id = auth.uid());
alter table public.notifications drop column removed_at;
commit;
