-- Optional light/dark company logo variants. The existing logo remains the light/default logo.
-- Apply after V1 company branding. No feature switches are changed by this migration.
begin;
do $pre$ begin
  if to_regprocedure('public.set_org_branding(uuid,bigint,text,text,bytea,integer,integer,boolean)') is null
     or to_regprocedure('public.get_org_branding(uuid)') is null then
    raise exception 'Company branding must be installed first';
  end if;
end $pre$;

create table public.org_branding_dark_logo (
  org_id uuid primary key references public.org_branding(org_id) on delete cascade,
  logo_rgba bytea not null,
  logo_width integer not null check (logo_width between 1 and 256),
  logo_height integer not null check (logo_height between 1 and 256),
  logo_version bigint not null check (logo_version > 0),
  constraint org_branding_dark_logo_pixels check (octet_length(logo_rgba) = logo_width::bigint * logo_height * 4)
);
alter table public.org_branding_dark_logo enable row level security;
revoke all on public.org_branding_dark_logo from public, anon, authenticated, service_role;

-- The existing reader enforces the branding switch and membership. No pixels are returned here.
create function public.get_org_branding_themes(p_org uuid)
returns table (org_id uuid, primary_color text, slogan text, has_logo boolean, logo_version bigint, version bigint,
               has_dark_logo boolean, dark_logo_version bigint)
language sql stable security definer set search_path = '' as $$
  select b.org_id, b.primary_color, b.slogan, b.has_logo, b.logo_version, b.version,
         d.org_id is not null, coalesce(d.logo_version, 0)
  from public.get_org_branding(p_org) b
  left join public.org_branding_dark_logo d on d.org_id = b.org_id;
$$;

create function public.get_org_dark_logo(p_org uuid, p_known_version bigint default null)
returns table (logo_rgba bytea, logo_width integer, logo_height integer, logo_version bigint)
language sql stable security definer set search_path = '' as $$
  select case when d.logo_version = p_known_version then null else d.logo_rgba end,
         d.logo_width, d.logo_height, d.logo_version
  from public.org_branding_dark_logo d
  where d.org_id = p_org and public.org_branding_on() and public.is_member(p_org);
$$;

-- The existing writer checks admin rights, locks the parent row and checks the expected version.
-- Both logo changes and the parent version update commit together.
create function public.set_org_branding_themes(
  p_org uuid, p_expected_version bigint, p_color text, p_slogan text,
  p_logo_rgba bytea default null, p_logo_width integer default null, p_logo_height integer default null,
  p_clear_logo boolean default false, p_dark_rgba bytea default null, p_dark_width integer default null,
  p_dark_height integer default null, p_clear_dark boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_dark boolean := p_dark_rgba is not null or p_dark_width is not null or p_dark_height is not null;
  v_clear boolean := coalesce(p_clear_dark, false);
  v_version bigint;
begin
  if v_dark and v_clear then raise exception 'Upload a dark logo or remove it, not both.'; end if;
  if v_dark and not coalesce(p_dark_rgba is not null and p_dark_width is not null and p_dark_height is not null
      and p_dark_width between 1 and 256 and p_dark_height between 1 and 256
      and octet_length(p_dark_rgba) = p_dark_width::bigint * p_dark_height * 4, false) then
    raise exception 'Dark logo: give width and height (1 to 256) and exactly width x height x 4 bytes of RGBA pixels.';
  end if;
  v_version := public.set_org_branding(p_org, p_expected_version, p_color, p_slogan,
    p_logo_rgba, p_logo_width, p_logo_height, p_clear_logo);
  if v_clear then
    delete from public.org_branding_dark_logo where org_id = p_org;
  elsif v_dark then
    insert into public.org_branding_dark_logo(org_id, logo_rgba, logo_width, logo_height, logo_version)
    values (p_org, p_dark_rgba, p_dark_width, p_dark_height, v_version)
    on conflict (org_id) do update set logo_rgba = excluded.logo_rgba, logo_width = excluded.logo_width,
      logo_height = excluded.logo_height, logo_version = excluded.logo_version;
  end if;
  return v_version;
end $$;

revoke all on function public.get_org_branding_themes(uuid), public.get_org_dark_logo(uuid,bigint),
  public.set_org_branding_themes(uuid,bigint,text,text,bytea,integer,integer,boolean,bytea,integer,integer,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.get_org_branding_themes(uuid), public.get_org_dark_logo(uuid,bigint),
  public.set_org_branding_themes(uuid,bigint,text,text,bytea,integer,integer,boolean,bytea,integer,integer,boolean)
  to authenticated;
commit;
