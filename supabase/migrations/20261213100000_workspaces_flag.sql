-- Workspaces (ships OFF). NOT APPLIED: needs separate exact migration approval.
-- feature_on(): fail-closed wrapper used by every new feature. Unlike feature_enabled(), a missing flag row, status 'off'
-- or emergency_off is OFF even for users in allow_users, and a null caller (anon, service jobs) is OFF.
create or replace function public.feature_on(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
     and coalesce((select f.status <> 'off' and not f.emergency_off from public.feature_flags f where f.key = p_key), false)
     and public.feature_enabled(p_key, (select auth.uid()));
$$;
revoke execute on function public.feature_on(text) from public, anon;
grant execute on function public.feature_on(text) to authenticated;

insert into public.feature_flags (key, name, description, routes, status, allow_users, rollout_pct)
values ('workspaces', 'Workspaces', 'Switch between personal and company workspaces (view filter only)', '{}', 'off', '{}', 100)
on conflict (key) do nothing;
