-- Rollback for 20261231030000_marketing_send_hold. Run by hand only, after Geovani approves.
-- Stops if any Marketing email is still held: resume them or choose not to send them first (Admin > Email), because the
-- earlier claim would never pick a held row up again. Otherwise restores email_claim and admin_email_overview exactly as
-- 20261231020000 left them and removes the resume / don't-send functions. No other data is touched.
begin;
do $$ begin
  if (select count(*) from public.rollback_marketing_send_hold) <> 2 then raise exception 'Saved definitions missing; stop'; end if;
  if exists (select 1 from public.email_outbox where status = 'queued' and skip_reason = public.email_hold_reason()) then
    raise exception 'Marketing emails are still held. Resume them or choose not to send them first.'; end if;
end $$;
do $$ declare d text; begin
  for d in select def from public.rollback_marketing_send_hold order by name loop execute d; end loop;
end $$;
drop function public.admin_email_resume_held(integer), public.admin_email_discard_held(integer), public.email_hold_reason();
drop table public.rollback_marketing_send_hold;
commit;
