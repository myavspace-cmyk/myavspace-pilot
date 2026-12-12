-- Non-destructive disable (default rollback): flag off and RPC execute revoked. Rows and files are kept. With the flag
-- off every storage policy denies upload, read (no signed URLs) and delete; signed URLs already issued expire within 120 s.
update public.feature_flags set status = 'off', allow_users = '{}' where key = 'floor_plans';
revoke execute on function public.room_plan_reserve, public.room_plan_publish, public.room_plan_discard,
  public.room_plan_delete_version, public.room_plan_pins_replace from authenticated;
