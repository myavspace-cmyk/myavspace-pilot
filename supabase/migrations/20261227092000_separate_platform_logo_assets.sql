-- Separate platform images. Existing platform artwork remains the initial
-- header and sidebar logo. Company branding is unaffected.
begin;
create table public.platform_logo_assets (
  kind text primary key check (kind in ('header','sidebar','sidebar_dark','app_icon')),
  version bigint not null default 0 check (version >= 0),
  width integer, height integer, rgba bytea,
  constraint platform_logo_pixels check (
    (width is null and height is null and rgba is null) or
    (width is not null and height is not null and rgba is not null
      and width between 1 and 256 and height between 1 and 256
      and octet_length(rgba) = width * height * 4)
  )
);
alter table public.platform_logo_assets enable row level security;
revoke all on public.platform_logo_assets from public, anon, authenticated, service_role;
insert into public.platform_logo_assets(kind,version,width,height,rgba)
select k.kind, case when u.logo_rgba is null then 0 else 1 end,
  u.logo_width, u.logo_height, u.logo_rgba
from public.ui_customization u cross join (values ('header'),('sidebar'),('app_icon')) k(kind)
where u.singleton and k.kind <> 'app_icon';
insert into public.platform_logo_assets(kind) values ('app_icon'),('sidebar_dark');

create function public.platform_nav_logo_versions() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind, case when rgba is null then 0 else version end), '{}'::jsonb)
  from public.platform_logo_assets where kind in ('header','sidebar','sidebar_dark') and auth.uid() is not null
$$;
create function public.admin_platform_logo_assets() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform public.admin_require_super(false);
  select jsonb_object_agg(kind, jsonb_build_object('version',version,'hasLogo',rgba is not null))
    into result from public.platform_logo_assets;
  return result;
end $$;
create function public.get_platform_nav_logo(p_kind text, p_version bigint)
returns table(width integer, height integer, rgba bytea)
language sql stable security definer set search_path = '' as $$
  select a.width,a.height,a.rgba from public.platform_logo_assets a
  where a.kind = p_kind and a.kind in ('header','sidebar','sidebar_dark') and a.version = p_version
    and a.rgba is not null and auth.uid() is not null
    and (public.admin_is_super() or (
      exists (select 1 from public.labor_roster where user_id = auth.uid())
      and not exists (select 1 from public.memberships where user_id = auth.uid())
    ))
$$;
-- The installed app icon is public, including before sign-in.
create function public.get_platform_app_icon()
returns table(width integer, height integer, rgba bytea, version bigint)
language sql stable security definer set search_path = '' as $$
  select a.width,a.height,a.rgba,a.version from public.platform_logo_assets a
  where a.kind = 'app_icon' and a.rgba is not null
$$;
create function public.platform_app_icon_version() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select version from public.platform_logo_assets where kind='app_icon' and rgba is not null),0)
$$;
create function public.admin_save_platform_logo(
  p_kind text, p_expected_version bigint, p_width integer, p_height integer, p_rgba bytea, p_clear boolean
) returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.platform_logo_assets;
begin
  perform public.admin_require_super(true);
  if p_kind is null or p_kind not in ('header','sidebar','sidebar_dark','app_icon') then raise exception 'Invalid logo location'; end if;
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
revoke all on function public.platform_nav_logo_versions(), public.admin_platform_logo_assets(),
  public.get_platform_nav_logo(text,bigint), public.get_platform_app_icon(),
  public.platform_app_icon_version(), public.admin_save_platform_logo(text,bigint,integer,integer,bytea,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.platform_nav_logo_versions(), public.admin_platform_logo_assets(),
  public.get_platform_nav_logo(text,bigint), public.admin_save_platform_logo(text,bigint,integer,integer,bytea,boolean) to authenticated;
grant execute on function public.get_platform_app_icon(), public.platform_app_icon_version() to anon, authenticated;
commit;
