alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id))
  or (kind = 'labor' and public.is_production_user())
  or (kind = 'production' and listed)
  or exists (select 1 from public.briefs b join public.quote_requests q on q.brief_id = b.id where b.planner_org = orgs.id and public.is_member(q.production_org))
);
