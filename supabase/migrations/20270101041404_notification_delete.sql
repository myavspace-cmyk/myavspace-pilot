-- People can delete their own notifications (owner request, 2026-12-31). Applied to production 2026-12-31 (ET).
-- Soft delete: the row stays with removed_at set, so a reminder that was already sent once (dedupe_key) is never sent
-- again. The read rule hides removed rows, so every list, count and badge leaves them out without further changes.
-- No data is changed by this migration. Rollback: supabase/rollback/20270101041404_notification_delete_rollback.sql
alter table public.notifications add column removed_at timestamptz;
alter policy notifications_select on public.notifications using (user_id = auth.uid() and removed_at is null);

-- Removes one notification, only if it belongs to the signed-in person; anyone else's id changes nothing.
create function public.remove_notification(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update public.notifications set removed_at = now(), read_at = coalesce(read_at, now())
  where id = p_id and user_id = auth.uid() and removed_at is null;
end $$;
revoke execute on function public.remove_notification(uuid) from public, anon;
grant execute on function public.remove_notification(uuid) to authenticated;
