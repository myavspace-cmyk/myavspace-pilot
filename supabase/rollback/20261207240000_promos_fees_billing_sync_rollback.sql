-- Rollback for 20261207240000_promos_fees_billing_sync (Supabase SQL editor, project owner).
begin;
drop trigger if exists billing_outbox_record on public.sandbox_plans;
drop trigger if exists audit_admin_change on public.promo_codes;
drop trigger if exists audit_admin_change on public.fee_rules;
do $$ declare r record; begin for r in select def from public.rollback_platform_p4 loop execute r.def; end loop; end $$;
drop function if exists public.redeem_promo(text), public.admin_promos(), public.admin_promo_save(uuid,text,text,text,numeric,integer,integer,text[],text[],date,date,integer,boolean),
  public.admin_promo_status(uuid,text), public.admin_fee_rules(), public.admin_fee_rule_save(uuid,text,text,text,numeric,numeric,numeric,date,date,boolean,text),
  public.admin_fee_preview(uuid,text,numeric,numeric), public.admin_billing_status(), public.promo_apply(uuid,text,uuid,uuid), public.platform_fee(uuid,text,numeric,numeric),
  public.billing_outbox_record();
alter table public.promo_redemptions rename to promo_redemptions_archive;
alter table public.promo_codes rename to promo_codes_archive;
alter table public.billing_outbox rename to billing_outbox_archive;
drop table public.fee_rules;
delete from public.pilot_settings where key = 'payment_provider';
drop table public.rollback_platform_p4;
commit;
