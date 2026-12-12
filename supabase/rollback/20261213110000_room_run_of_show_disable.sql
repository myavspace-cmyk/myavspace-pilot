-- Non-destructive disable (default rollback): flag off and RPC execute revoked. Data is kept; the app hides the
-- section whenever feature_on('ros') is false or errors.
update public.feature_flags set status = 'off', allow_users = '{}' where key = 'ros';
revoke execute on function public.ros_room_save, public.ros_room_delete, public.ros_items_replace,
  public.ros_access_set, public.ros_event_tz_set, public.ros_assign_room from authenticated;
