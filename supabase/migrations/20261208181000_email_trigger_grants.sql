-- Trigger functions from 20261208180000_email_notifications are never called directly: take EXECUTE away from app roles (advisor lint).
revoke execute on function public.trg_notification_email(), public.trg_comm_delivery_email(), public.trg_invite_email(), public.trg_events_notify(),
  public.trg_staffing_schedule_notify(), public.trg_offer_receipt_email() from public, anon, authenticated;
