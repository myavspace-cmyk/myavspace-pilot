do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('gig_apps' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''gig_apps'', ''Review gig applicants: '' || r.position, e.name, ''/gigs'', r.work_date
    from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id, me
    where g.status = ''open'' and public.is_member(g.labor_org)
      and exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.status = ''applied'')
\1order by 5 nulls last');
    if position('gig_apps' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

create or replace function public.trg_gig_app_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g public.gigs; r public.staffing_requests; who text; ev text;
begin
  if new.status = 'applied' and (tg_op = 'INSERT' or old.status is distinct from 'applied') then
    select * into g from public.gigs where id = new.gig_id;
    select * into r from public.staffing_requests where id = g.request_id;
    select full_name into who from public.profiles where id = new.user_id;
    select name into ev from public.events where id = g.event_id;
    perform public.notify_org(g.labor_org, g.event_id, 'gig_app', coalesce(who, 'A freelancer') || ' applied for ' || r.position || ' · ' || ev, '/gigs');
  end if;
  return new;
end $$;
