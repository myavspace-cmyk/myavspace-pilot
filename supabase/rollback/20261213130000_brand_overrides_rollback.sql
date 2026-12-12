-- DESTRUCTIVE full rollback: removes saved company and personal colors. Founder approval required.
begin;
drop function if exists public.set_org_accent(uuid, text), public.set_my_accent(text, text), public.accent_passes(text),
  public.brand_derive(text, text), public.brand_worst(text, text), public.brand_mix(text, text, int), public.brand_ratio(text, text),
  public.brand_lum(text), public.brand_lin(int);
alter table public.profiles drop column if exists accent_source, drop column if exists accent_color;
alter table public.orgs drop column if exists accent_color;
delete from public.feature_flags where key = 'brand_overrides';
commit;
