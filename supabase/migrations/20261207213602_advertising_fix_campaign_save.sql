-- advertising_fix_campaign_save: exactly the statement production recorded for this migration (supabase_migrations.schema_migrations),
-- restored by the history reconciliation (#51). Its definition is also in the advertising migration; re-applying it is harmless.
create or replace function public.admin_campaign_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; v_url text := trim(coalesce(p ->> 'url', ''));
  arr text[] := array(select jsonb_array_elements_text(coalesce(p -> 'placements', '[]')));
begin
  perform public.admin_require('advertising');
  if length(trim(coalesce(p ->> 'name', ''))) < 2 or length(trim(coalesce(p ->> 'headline', ''))) < 2 then raise exception 'Enter a campaign name and headline'; end if;
  if v_url !~* '^https://[^\s]+\.[^\s]+' then raise exception 'The destination must be an https:// web address'; end if;
  if not exists (select 1 from public.advertisers where id = (p ->> 'advertiser_id')::uuid) then raise exception 'Choose the advertiser'; end if;
  if exists (select 1 from unnest(arr) k where not exists (select 1 from public.ad_placements where key = k)) then raise exception 'Unknown placement'; end if;
  if (p ->> 'ends_on') is not null and (p ->> 'starts_on') is not null and (p ->> 'ends_on') <> '' and (p ->> 'starts_on') <> '' and (p ->> 'ends_on')::date < (p ->> 'starts_on')::date then raise exception 'End date is before start date'; end if;
  if v is null then insert into public.ad_campaigns (advertiser_id, name, headline, url, created_by) values ((p ->> 'advertiser_id')::uuid, 'x', 'x', 'https://x.x', auth.uid()) returning id into v; end if;
  update public.ad_campaigns set advertiser_id = (p ->> 'advertiser_id')::uuid, agreement_id = nullif(p ->> 'agreement_id', '')::uuid, name = left(trim(p ->> 'name'), 120),
    headline = left(trim(p ->> 'headline'), 90), body = nullif(left(trim(coalesce(p ->> 'body', '')), 200), ''), cta_label = coalesce(nullif(left(trim(coalesce(p ->> 'cta_label', '')), 30), ''), 'Learn more'),
    url = left(v_url, 600), logo_url = nullif(p ->> 'logo_url', ''), image_url = nullif(p ->> 'image_url', ''), mobile_image_url = nullif(p ->> 'mobile_image_url', ''), video_url = nullif(p ->> 'video_url', ''),
    placements = arr, starts_on = nullif(p ->> 'starts_on', '')::date, ends_on = nullif(p ->> 'ends_on', '')::date,
    priority = coalesce(nullif(p ->> 'priority', '')::int, 5), weight = coalesce(nullif(p ->> 'weight', '')::int, 10),
    max_impressions = nullif(p ->> 'max_impressions', '')::int, freq_cap_day = nullif(p ->> 'freq_cap_day', '')::int,
    pricing_model = coalesce(nullif(p ->> 'pricing_model', ''), 'flat'), rate = coalesce(nullif(p ->> 'rate', '')::numeric, 0), budget = nullif(p ->> 'budget', '')::numeric,
    target_categories = array(select jsonb_array_elements_text(coalesce(p -> 'target_categories', '[]'))),
    target_plans = array(select jsonb_array_elements_text(coalesce(p -> 'target_plans', '[]'))),
    target_departments = array(select (jsonb_array_elements_text(coalesce(p -> 'target_departments', '[]')))::uuid),
    target_positions = array(select (jsonb_array_elements_text(coalesce(p -> 'target_positions', '[]')))::uuid),
    target_markets = array(select trim(x) from jsonb_array_elements_text(coalesce(p -> 'target_markets', '[]')) x where trim(x) <> ''),
    target_industries = array(select trim(x) from jsonb_array_elements_text(coalesce(p -> 'target_industries', '[]')) x where trim(x) <> ''),
    updated_at = now()
  where id = v;
  return v;
end $$;
