-- Let production and labor companies read the master positions and skills of
-- freelancers who chose to be findable (Find freelancers), matching find_freelancers().
create or replace function public.sees_discoverable(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.discoverable and not exists (select 1 from public.memberships m where m.user_id = p.id))
    and exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind in ('labor','production'));
$$;
alter policy up_read on public.user_positions using ((user_id = auth.uid()) or public.is_pilot_admin() or exists (select 1 from public.profiles p where p.id = user_positions.user_id) or public.sees_discoverable(user_id));
alter policy us_read on public.user_skills using ((user_id = auth.uid()) or public.is_pilot_admin() or exists (select 1 from public.profiles p where p.id = user_skills.user_id) or public.sees_discoverable(user_id));
revoke execute on function public.sees_discoverable(uuid) from public, anon;
