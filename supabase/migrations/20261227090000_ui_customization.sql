-- Review and apply separately through the approved database change process.
begin;
create table public.ui_customization (
  singleton boolean primary key default true check (singleton),
  settings jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  logo_version bigint not null default 0,
  logo_width integer,
  logo_height integer,
  logo_rgba bytea,
  constraint ui_logo_pixels check (
    (logo_width is null and logo_height is null and logo_rgba is null) or
    (logo_width is not null and logo_height is not null and logo_rgba is not null
      and logo_width between 1 and 256 and logo_height between 1 and 256
      and octet_length(logo_rgba) = logo_width * logo_height * 4)
  )
);
insert into public.ui_customization(singleton) values (true);
alter table public.ui_customization enable row level security;
revoke all on public.ui_customization from public, anon, authenticated, service_role;

create function public.my_ui_customization() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('settings', settings, 'logoVersion', case when logo_rgba is null then 0 else logo_version end)
  from public.ui_customization where singleton and auth.uid() is not null
$$;
create function public.admin_ui_customization() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.ui_customization;
begin
  perform public.admin_require_super(false);
  select * into strict r from public.ui_customization where singleton;
  return jsonb_build_object('settings', r.settings, 'version', r.version, 'logoVersion', r.logo_version, 'hasLogo', r.logo_rgba is not null);
end $$;

-- The platform logo is available only to the independent freelancer workspace.
create function public.get_platform_ui_logo(p_version bigint)
returns table(width integer, height integer, rgba bytea)
language sql stable security definer set search_path = '' as $$
  select logo_width, logo_height, logo_rgba from public.ui_customization
  where singleton and logo_version = p_version and logo_rgba is not null
    and auth.uid() is not null
    and exists (select 1 from public.labor_roster where user_id = auth.uid())
    and not exists (select 1 from public.memberships where user_id = auth.uid())
$$;

-- Only public installation metadata is exposed to signed-out browsers.
create function public.app_install_metadata() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', coalesce(settings->>'appName','MyAVSpace'),
    'short_name', coalesce(settings->>'appShortName','MyAVSpace'),
    'theme_color', coalesce(settings->>'appThemeColor','#8208c9'))
  from public.ui_customization where singleton
$$;

create function public.admin_save_ui_customization(
  p_expected_version bigint, p_settings jsonb, p_width integer default null,
  p_height integer default null, p_rgba bytea default null, p_clear boolean default false
) returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.ui_customization; m jsonb; e jsonb; k text; h text; ic text; seen text[];
  catalog text[] := array['/notifications','/','/messages','/bulletin','/tasks','/classes','/gigs','/jobs',
    '/schedule','/invoices','/find-av','/requests','/crew','/find','/warehouse','/rentals','/billing','/team',
    '/account-executive','/sales-quotes','/admin','/quiz','/evaluations','/help','/plans','/settings'];
  icons text[] := array['productions','schedule','crew','team','profile','dashboard','settings','bulletin','tasks',
    'classes','jobs','bell','gigs','find','suggest','plans','warehouse','rentals','invoices'];
begin
  perform public.admin_require_super(true);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'Invalid settings'; end if;
  foreach k in array array['headerHeight','bottomHeight','headerLogoSize','sidebarLogoSize'] loop
    if jsonb_typeof(p_settings->k) is distinct from 'number' or (p_settings->>k) !~ '^[0-9]{1,3}$' then
      raise exception 'Invalid size'; end if;
  end loop;
  if (p_settings->>'headerHeight')::int not between 48 and 160
    or (p_settings->>'bottomHeight')::int not between 44 and 120
    or (p_settings->>'headerLogoSize')::int not between 20 and 140
    or (p_settings->>'sidebarLogoSize')::int not between 20 and 140 then raise exception 'Size out of range'; end if;
  if jsonb_typeof(p_settings->'appName') is distinct from 'string'
    or length(trim(p_settings->>'appName')) not between 1 and 60
    or jsonb_typeof(p_settings->'appShortName') is distinct from 'string'
    or length(trim(p_settings->>'appShortName')) not between 1 and 20
    or coalesce(p_settings->>'appThemeColor','') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid app settings'; end if;
  foreach k in array array['side','bottom'] loop
    m := p_settings->k;
    if m is null or m = 'null'::jsonb then continue; end if;
    if jsonb_typeof(m) <> 'array' then raise exception 'Invalid menu'; end if;
    if jsonb_array_length(m) > 40 then raise exception 'Too many menu items'; end if;
    seen := array[]::text[];
    for e in select value from jsonb_array_elements(m) loop
      h := e->>'href'; ic := e->>'icon';
      if jsonb_typeof(e) <> 'object' or h is null or h = any(seen)
        or not (h = any(catalog) or (length(h) <= 500 and h ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]<>]*)?$'))
        or ic is null or not (ic = any(icons))
        or jsonb_typeof(e->'label') is distinct from 'string' or length(trim(e->>'label')) not between 1 and 40
        then raise exception 'Invalid menu item'; end if;
      seen := array_append(seen, h);
    end loop;
  end loop;
  if coalesce(p_clear,false) and (p_width is not null or p_height is not null or p_rgba is not null) then
    raise exception 'Upload or remove the logo, not both'; end if;
  if p_width is not null or p_height is not null or p_rgba is not null then
    if not coalesce(p_width between 1 and 256 and p_height between 1 and 256
      and p_rgba is not null and octet_length(p_rgba) = p_width * p_height * 4, false) then
      raise exception 'Invalid logo pixels'; end if;
  end if;
  select * into strict r from public.ui_customization where singleton for update;
  perform public.admin_require_super(true);
  if p_expected_version is null or p_expected_version <> r.version then
    raise exception 'Settings changed. Reload and try again.'; end if;
  update public.ui_customization set settings = p_settings, version = version + 1,
    logo_version = case when p_clear or p_rgba is not null then logo_version + 1 else logo_version end,
    logo_width = case when p_clear then null when p_rgba is not null then p_width else logo_width end,
    logo_height = case when p_clear then null when p_rgba is not null then p_height else logo_height end,
    logo_rgba = case when p_clear then null when p_rgba is not null then p_rgba else logo_rgba end
    where singleton;
  perform public.admin_audit_write('ui_customization_save','platform','ui',
    jsonb_build_object('settings',r.settings,'logoVersion',r.logo_version),
    jsonb_build_object('settings',p_settings,'logoChanged',coalesce(p_clear,false) or p_rgba is not null), null);
  return r.version + 1;
end $$;

revoke all on function public.my_ui_customization(), public.admin_ui_customization(),
  public.get_platform_ui_logo(bigint), public.app_install_metadata(),
  public.admin_save_ui_customization(bigint,jsonb,integer,integer,bytea,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.my_ui_customization(), public.admin_ui_customization(),
  public.get_platform_ui_logo(bigint), public.admin_save_ui_customization(bigint,jsonb,integer,integer,bytea,boolean) to authenticated;
grant execute on function public.app_install_metadata() to anon, authenticated;
-- Personal logo uploads are no longer available. Existing data is retained.
do $guard$
begin
  if to_regprocedure('public.set_my_favicon(integer,integer,bytea)') is not null then
    execute 'revoke execute on function public.set_my_favicon(integer,integer,bytea) from authenticated';
  end if;
end $guard$;
commit;
