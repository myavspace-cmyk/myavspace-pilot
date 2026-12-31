-- Rollback for 20261231020000_marketing_design_safeguards. Run by hand only, after Geovani approves.
-- Restores email_claim(integer), admin_comm_save, admin_comm_template_save, admin_comm_submit and admin_comm_review exactly as
-- they were (saved by the migration), then removes the helpers. No table data is touched. Any designed newsletter still queued
-- will then be claimed by whichever worker is running, so roll the app back (MARKETING_DESIGN_READY off) or keep the
-- updated send-email worker deployed.
begin;
do $$ begin
  if (select count(*) from public.rollback_marketing_safeguards) <> 5 then raise exception 'Saved definitions missing; stop'; end if;
end $$;
drop function public.email_claim(integer, text[]);
do $$ declare d text; begin
  for d in select def from public.rollback_marketing_safeguards order by name loop execute d; end loop;
end $$;
revoke execute on function public.email_claim(integer) from public, anon, authenticated;
grant execute on function public.email_claim(integer) to service_role;
drop function public.comm_design_check(text, text[], text), public.comm_postal_check(text, text[]), public.comm_is_design(text);
drop table public.rollback_marketing_safeguards;
commit;
