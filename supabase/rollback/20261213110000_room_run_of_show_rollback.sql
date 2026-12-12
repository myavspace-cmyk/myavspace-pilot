-- DESTRUCTIVE full rollback: deletes all rooms, run-of-show items, delegations and notification logs, and the
-- events.timezone and staffing_requests.room_id columns. Run only with founder approval, after a backup/export.
begin;
drop trigger if exists events_tz_guard on public.events;
drop function if exists public.ros_assign_room, public.ros_access_set, public.ros_event_tz_set, public.ros_items_replace, public.ros_room_delete,
  public.ros_room_save, public.ros_notify, public.ros_resolve, public.ros_can_edit, public.ros_can_read,
  public.ros_is_producer, public.ros_delegation_valid, public.ros_event_tz, public.ros_event_tz_internal, public.ros_tz_guard cascade;
alter table public.staffing_requests drop column if exists room_id;
drop table if exists public.ros_notify_log, public.ros_access, public.ros_items, public.event_rooms;
alter table public.events drop column if exists timezone;
delete from public.feature_flags where key = 'ros';
commit;
