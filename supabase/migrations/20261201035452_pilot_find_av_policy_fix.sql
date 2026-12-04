create or replace function public.brief_visible(p_brief uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b where b.id = p_brief and public.is_member(b.planner_org))
      or exists (select 1 from public.quote_requests r where r.brief_id = p_brief and public.is_member(r.production_org));
$$;
create or replace function public.planner_asked_me(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b join public.quote_requests q on q.brief_id = b.id where b.planner_org = p_org and public.is_member(q.production_org));
$$;
create or replace function public.brief_is_mine(p_brief uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b where b.id = p_brief and public.is_member(b.planner_org));
$$;
alter policy briefs_select on public.briefs using (public.brief_visible(id));
alter policy quote_requests_select on public.quote_requests using (public.is_member(production_org) or public.brief_is_mine(brief_id));
alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id))
  or (kind = 'labor' and public.is_production_user())
  or (kind = 'production' and listed)
  or public.planner_asked_me(id)
);
revoke execute on function public.brief_visible(uuid), public.planner_asked_me(uuid), public.brief_is_mine(uuid) from public, anon;
grant execute on function public.brief_visible(uuid), public.planner_asked_me(uuid), public.brief_is_mine(uuid) to authenticated;
