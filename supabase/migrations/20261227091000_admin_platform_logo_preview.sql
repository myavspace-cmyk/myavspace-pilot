-- Allow a currently verified Super Admin to preview the platform logo.
-- Keep the existing independent-freelancer access restriction for other users.
begin;
create or replace function public.get_platform_ui_logo(p_version bigint)
returns table(width integer, height integer, rgba bytea)
language sql stable security definer set search_path = '' as $$
  select logo_width, logo_height, logo_rgba from public.ui_customization
  where singleton and logo_version = p_version and logo_rgba is not null
    and auth.uid() is not null
    and (public.admin_is_super() or (
      exists (select 1 from public.labor_roster where user_id = auth.uid())
      and not exists (select 1 from public.memberships where user_id = auth.uid())
    ))
$$;
revoke all on function public.get_platform_ui_logo(bigint) from public, anon;
grant execute on function public.get_platform_ui_logo(bigint) to authenticated;
commit;
