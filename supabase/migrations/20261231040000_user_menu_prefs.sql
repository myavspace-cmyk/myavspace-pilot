-- Per-user menu order (menu organizer, switch menu_organizer). Owner direction on Issue #12, 2026-12-31. Needs approval.
-- Each user can reorder, hide and reset the pages of their workstation menu (phone slide-up menu and desktop sidebar);
-- the first 5 visible pages are their bottom bar. Saved per user and per workstation, so it follows them across devices.
--
-- Display only. The app shows a saved page only if it is already in that account's menu, and every page keeps its own
-- access checks, so a preference can never grant access to anything. A user reads and writes only their own row,
-- through the three functions below; the table has no direct access. No existing table or data is changed.
-- Rollback: supabase/rollback/20261231040000_user_menu_prefs_rollback.sql (drops the table: saved orders are lost and
-- menus return to their defaults).

create table public.user_menu_prefs (
  user_id uuid not null references auth.users(id) on delete cascade,
  workstation text not null check (workstation in ('freelancer','staff','labor_provider','production','labor_department',
    'event_planner','super_admin','platform_ae')),
  item_order text[] not null default '{}' check (cardinality(item_order) <= 60),
  hidden text[] not null default '{}' check (cardinality(hidden) <= 60),
  updated_at timestamptz not null default now(),
  primary key (user_id, workstation)
);
alter table public.user_menu_prefs enable row level security;
revoke all on public.user_menu_prefs from public, anon, authenticated;

-- { "<workstation>": { "order": [...], "hidden": [...] } } for the signed-in user; {} for anyone else.
create function public.my_menu_prefs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.workstation, jsonb_build_object('order', to_jsonb(p.item_order), 'hidden', to_jsonb(p.hidden))), '{}')
  from public.user_menu_prefs p where p.user_id = auth.uid() $$;

-- Saves the signed-in user's order for one workstation. Paths only (no query string or host), each once; hidden pages
-- must also be in the order. Anything else is refused rather than silently changed.
create function public.my_menu_save(p_workstation text, p_order text[], p_hidden text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare o text[] := coalesce(p_order, '{}'); h text[] := coalesce(p_hidden, '{}');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_workstation is null or p_workstation not in ('freelancer','staff','labor_provider','production','labor_department',
    'event_planner','super_admin','platform_ae') then raise exception 'Unknown workstation'; end if;
  if cardinality(o) > 60 or cardinality(h) > 60 then raise exception 'Too many menu items'; end if;
  if exists (select 1 from unnest(o || h) x where x is null or x !~ '^/([a-z0-9_-][a-z0-9/_-]{0,79})?$') then raise exception 'Invalid menu item'; end if;
  if (select count(*) from unnest(o)) <> (select count(distinct x) from unnest(o) x) then raise exception 'Duplicate menu item'; end if;
  if not h <@ o then raise exception 'Hidden items must be in the order'; end if;
  insert into public.user_menu_prefs as p (user_id, workstation, item_order, hidden, updated_at)
  values (auth.uid(), p_workstation, o, (select coalesce(array_agg(distinct x), '{}') from unnest(h) x), now())
  on conflict (user_id, workstation) do update set item_order = excluded.item_order, hidden = excluded.hidden, updated_at = now();
end $$;

-- Back to the standard layout for one workstation.
create function public.my_menu_reset(p_workstation text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from public.user_menu_prefs where user_id = auth.uid() and workstation = p_workstation;
end $$;

revoke execute on function public.my_menu_prefs(), public.my_menu_save(text, text[], text[]), public.my_menu_reset(text) from public, anon;
grant execute on function public.my_menu_prefs(), public.my_menu_save(text, text[], text[]), public.my_menu_reset(text) to authenticated;
