-- Personal tab icons contain decoded pixels only. No account can read or write
-- another account's icon. Apply through the normal reviewed migration process.
begin;

create table public.personal_favicons (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  width integer not null check (width between 1 and 256),
  height integer not null check (height between 1 and 256),
  rgba bytea not null,
  constraint personal_favicons_pixels check (octet_length(rgba) = width * height * 4)
);
alter table public.personal_favicons enable row level security;
revoke all on public.personal_favicons from public, anon, authenticated, service_role;

create function public.get_my_favicon()
returns table (width integer, height integer, rgba bytea)
language sql stable security definer set search_path = '' as $$
  select f.width, f.height, f.rgba from public.personal_favicons f
  where f.user_id = auth.uid()
$$;

create function public.set_my_favicon(p_width integer, p_height integer, p_rgba bytea)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id = uid) then
    raise exception 'Sign in to save your personal logo.';
  end if;
  if p_width is null and p_height is null and p_rgba is null then
    delete from public.personal_favicons f where f.user_id = uid;
    return;
  end if;
  if p_width is null or p_height is null or p_rgba is null
    or p_width not between 1 and 256 or p_height not between 1 and 256 then
    raise exception 'Invalid logo dimensions.';
  end if;
  if octet_length(p_rgba) <> p_width * p_height * 4 then
    raise exception 'Invalid logo pixels.';
  end if;
  insert into public.personal_favicons (user_id, width, height, rgba)
  values (uid, p_width, p_height, p_rgba)
  on conflict (user_id) do update set width = excluded.width, height = excluded.height, rgba = excluded.rgba;
end;
$$;

revoke all on function public.get_my_favicon() from public, anon, authenticated, service_role;
revoke all on function public.set_my_favicon(integer, integer, bytea) from public, anon, authenticated, service_role;
grant execute on function public.get_my_favicon() to authenticated;
grant execute on function public.set_my_favicon(integer, integer, bytea) to authenticated;
commit;
