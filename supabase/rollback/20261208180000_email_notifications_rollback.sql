-- Rollback for 20261208180000_email_notifications. Run by hand only, after Geovani approves (drops objects).
select cron.unschedule('mavs-email-worker');
select cron.unschedule('mavs-reminders');
drop trigger if exists notification_email on public.notifications;
drop trigger if exists comm_delivery_email on public.comm_deliveries;
drop trigger if exists invite_email on public.pilot_invites;
drop trigger if exists events_notify on public.events;
drop trigger if exists staffing_schedule_notify on public.staffing_requests;
drop trigger if exists offer_receipt_email on public.offers;
drop function if exists public.trg_notification_email(), public.trg_comm_delivery_email(), public.trg_invite_email(), public.trg_events_notify(),
  public.trg_staffing_schedule_notify(), public.trg_offer_receipt_email(), public.reminders_due(), public.email_claim(integer),
  public.email_mark(bigint,boolean,text,text,boolean), public.email_kick(), public.set_message_prefs(boolean,boolean,boolean),
  public.comm_unsubscribe_category(text,text), public.admin_email_overview(), public.admin_email_log(text,text,text,bigint),
  public.admin_email_type_save(text,text,text,text,boolean), public.admin_email_retry(bigint), public.admin_email_test(text),
  public.admin_email_switch(boolean), public.email_enqueue(text,uuid,text,jsonb,uuid,uuid,bigint,text), public.email_fill(text,jsonb,text,jsonb),
  public.email_allowed(uuid,text), public.notify_once(uuid,uuid,text,text,text,text), public.event_people(uuid);
drop table if exists public.email_outbox;
drop table if exists public.email_types;
-- Restore my_comm_prefs() as it was.
do $$ declare d text; begin
  select def into d from public.rollback_platform_p11 where name = 'my_comm_prefs()'; if d is not null then execute d; end if;
end $$;
-- Kept on purpose (harmless, holds member choices): comm_prefs.email_reminders, comm_prefs.reminders_unsubscribed_at,
-- notifications.dedupe_key and its index, and any reminder notifications already created.
