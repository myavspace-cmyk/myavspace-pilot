do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('gig_apps' in d) = 0 then
    d := replace(d, '  -- Check-in lead', '  union all
  select ''gig_apps'', ''Review gig applicants: '' || r.position, e.name, ''/gigs'', r.work_date
    from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id, me
    where g.status = ''open'' and public.is_member(g.labor_org)
      and exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.status = ''applied'')
  -- Check-in lead');
    execute d;
  end if;
end $do$;
select position('gig_apps' in pg_get_functiondef('public.action_items()'::regprocedure)) > 0 as ok;
