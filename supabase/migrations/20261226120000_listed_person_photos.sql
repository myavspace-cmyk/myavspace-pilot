-- Photo access for the two views that already expose names through scoped RPCs.
-- Other avatar reads use the existing profiles SELECT policy.
create or replace function public.listed_person_photos(p_ids uuid[], p_context text)
returns table (id uuid, avatar_path text, avatar_pos text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_ids is null or cardinality(p_ids) > 100 then return; end if;
  if p_context = 'bulletin' then
    return query
      select p.id, p.avatar_path, p.avatar_pos from public.profiles p
      where p.id = any(p_ids) and exists (select 1 from public.people_names(p_ids) n where n.id = p.id);
  elsif p_context = 'directory' then
    if not exists (
      select 1 from public.memberships m join public.orgs o on o.id = m.org_id
      where m.user_id = auth.uid() and o.kind in ('labor', 'production')
    ) then return; end if;
    return query
      select p.id, p.avatar_path, p.avatar_pos from public.profiles p
      where p.id = any(p_ids) and p.discoverable and p.id <> auth.uid()
        and not exists (select 1 from public.memberships m where m.user_id = p.id);
  end if;
end $$;

revoke all on function public.listed_person_photos(uuid[], text) from public, anon;
grant execute on function public.listed_person_photos(uuid[], text) to authenticated;
