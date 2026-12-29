-- Every MyAVSpace logo comes from Super Admin uploads (Admin > Customization), owner request on Issue #12 (2026-12-28).
-- New upload slots: the faded Dashboard logo (light and dark mode) and the browser-tab favicon. The platform logos are
-- public brand images, so the header logo, the faded logos and the favicon can be read by anyone (public site, sign-in
-- pages, public profiles, emails); the side-menu logos keep their existing rules. Until a slot has an upload, the app
-- keeps using the built-in image for it. Company logos (company branding) are unchanged.

alter table public.platform_logo_assets drop constraint platform_logo_assets_kind_check;
alter table public.platform_logo_assets add constraint platform_logo_assets_kind_check
  check (kind in ('header','sidebar','sidebar_dark','app_icon','watermark','watermark_dark','favicon'));
insert into public.platform_logo_assets (kind) values ('watermark'), ('watermark_dark'), ('favicon') on conflict (kind) do nothing;

-- Same as 20261227092000, with the three new slots allowed.
create or replace function public.admin_save_platform_logo(
  p_kind text, p_expected_version bigint, p_width integer, p_height integer, p_rgba bytea, p_clear boolean
) returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.platform_logo_assets;
begin
  perform public.admin_require_super(true);
  if p_kind is null or p_kind not in ('header','sidebar','sidebar_dark','app_icon','watermark','watermark_dark','favicon') then raise exception 'Invalid logo location'; end if;
  if coalesce(p_clear,false) then
    if p_width is not null or p_height is not null or p_rgba is not null then raise exception 'Choose upload or reset'; end if;
  elsif not coalesce(p_width between 1 and 256 and p_height between 1 and 256
      and p_rgba is not null and octet_length(p_rgba) = p_width * p_height * 4, false) then
    raise exception 'Invalid logo pixels';
  end if;
  select * into strict r from public.platform_logo_assets where kind = p_kind for update;
  perform public.admin_require_super(true);
  if p_expected_version is null or p_expected_version <> r.version then raise exception 'Logo changed. Reload and try again.'; end if;
  update public.platform_logo_assets set version = version + 1,
    width = case when p_clear then null else p_width end,
    height = case when p_clear then null else p_height end,
    rgba = case when p_clear then null else p_rgba end where kind = p_kind;
  -- Keep the previous header logo available to older deployments.
  if p_kind = 'header' then
    update public.ui_customization set logo_version = logo_version + 1, version = version + 1,
      logo_width = case when p_clear then null else p_width end,
      logo_height = case when p_clear then null else p_height end,
      logo_rgba = case when p_clear then null else p_rgba end where singleton;
  end if;
  perform public.admin_audit_write('platform_logo_save','platform',p_kind,
    jsonb_build_object('version',r.version), jsonb_build_object('version',r.version + 1,'cleared',coalesce(p_clear,false)),null);
  return r.version + 1;
end $$;

-- Current version of each public logo (0 = no upload yet: use the built-in image).
create or replace function public.platform_public_logos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind, case when rgba is null then 0 else version end), '{}'::jsonb)
  from public.platform_logo_assets where kind in ('header','watermark','watermark_dark','favicon')
$$;
create or replace function public.get_platform_public_logo(p_kind text, p_version bigint)
returns table(width integer, height integer, rgba bytea)
language sql stable security definer set search_path = '' as $$
  select a.width, a.height, a.rgba from public.platform_logo_assets a
  where a.kind = p_kind and a.kind in ('header','watermark','watermark_dark','favicon') and a.version = p_version and a.rgba is not null
$$;
revoke all on function public.platform_public_logos(), public.get_platform_public_logo(text, bigint) from public;
grant execute on function public.platform_public_logos(), public.get_platform_public_logo(text, bigint) to anon, authenticated;
