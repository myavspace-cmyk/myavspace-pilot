-- DESTRUCTIVE full rollback: removes floor plan rows, pins, policies and functions. Run only with founder approval,
-- after exporting plans. FILES ARE NOT DELETED HERE: empty the room-plans bucket through the Storage API first
-- (never by deleting storage.objects rows, which would leave files behind). The bucket row is removed only if empty.
begin;
drop policy if exists room_plans_obj_insert on storage.objects;
drop policy if exists room_plans_obj_select on storage.objects;
drop policy if exists room_plans_obj_delete on storage.objects;
drop function if exists public.plans_cleanup_claim, public.room_plan_mark_rejected, public.room_plan_mark_verified,
  public.room_plan_pins_replace, public.room_plan_delete_version, public.room_plan_discard, public.room_plan_publish,
  public.room_plan_reserve, public.plan_notify, public.plan_object_delete_ok, public.plan_object_read, public.plan_upload_ok,
  public.plan_is_admin cascade;
drop table if exists public.room_plan_pins, public.plan_notify_log, public.room_plans;
drop function if exists public.plan_can_edit, public.plan_can_read;
delete from storage.buckets where id = 'room-plans' and not exists (select 1 from storage.objects where bucket_id = 'room-plans');
delete from public.feature_flags where key = 'floor_plans';
commit;
