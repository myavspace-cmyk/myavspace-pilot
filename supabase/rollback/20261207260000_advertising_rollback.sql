-- Rollback for 20261207260000_advertising (Supabase SQL editor, project owner). Keeps the data as *_archive tables.
begin;
do $$ declare t text; begin
  foreach t in array array['advertisers','advertiser_contacts','ad_packages','ad_agreements','ad_invoices','ad_placements','ad_campaigns'] loop
    execute format('drop trigger if exists audit_admin_change on public.%I', t);
  end loop;
end $$;
drop function if exists public.ad_serve(text), public.ad_click(uuid), public.set_ad_personalization(boolean), public.admin_ads(), public.admin_advertiser(uuid),
  public.admin_advertiser_save(uuid,text,text,text,text,text), public.admin_advertiser_status(uuid,text,text), public.admin_advertiser_contact(uuid,uuid,text,text,text,text,boolean),
  public.admin_ad_package_save(uuid,text,text,numeric,text[],text,boolean), public.admin_ad_agreement_save(uuid,uuid,uuid,text,text,numeric,numeric,numeric,date,date,text,text,date),
  public.admin_ad_invoice_save(uuid,uuid,numeric,date,date,text), public.admin_ad_invoice_status(uuid,text,text,date), public.admin_placement_save(text,text,boolean,integer,integer,integer,integer),
  public.admin_campaign_save(uuid,jsonb), public.admin_campaign_status(uuid,text), public.admin_campaign_duplicate(uuid), public.admin_campaign_report(uuid),
  public.viewer_sees_ads(uuid), public.ad_stats(uuid,timestamptz);
drop function if exists public.ad_campaign_live(public.ad_campaigns);
drop policy if exists ad_creatives_insert on storage.objects; drop policy if exists ad_creatives_update on storage.objects; drop policy if exists ad_creatives_delete on storage.objects;
alter table public.profiles drop column ad_personalization;
do $$ declare t text; begin
  foreach t in array array['ad_impressions','ad_campaigns','ad_placements','ad_invoices','ad_agreements','ad_packages','advertiser_contacts','advertisers'] loop
    execute format('alter table public.%I rename to %I', t, t || '_archive');
  end loop;
end $$;
commit;
-- The ad-creatives storage bucket is left in place (delete it from the dashboard if wanted). Then revert the app commit.
