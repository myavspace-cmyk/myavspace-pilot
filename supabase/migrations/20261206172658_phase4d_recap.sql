-- Phase 4d: show recap and "remember for next time".
-- * show_recap: one row of numbers for a show, for production office staff (whole show) and outside labor companies
--   (their own crew and their own invoices only). Planners, in-house technicians and freelancers get nothing.
-- * remember_notes: "remember for next time" and "improve" notes from earlier shows at the same venue or for the same
--   client (planner), so they show up on the next show. Only the caller's own notes and notes shared with their company.

create or replace function public.show_recap(p_event uuid)
returns table(crew_people int, shifts int, hours_approved numeric, hours_waiting int, late_checkins int,
  gear_units int, gear_returned int, gear_damaged int, damaged_items text,
  rentals_count int, rentals_total numeric, labor_invoiced numeric, quote_total numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare e public.events; v_role text := public.event_role(p_event); office boolean; labs uuid[];
begin
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'Not found'; end if;
  office := v_role = 'production' and public.sees_gear(e.production_org);
  if office then
    labs := null;  -- whole show
  elsif v_role = 'labor' then
    labs := array(select m.org_id from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind = 'labor');
  else
    raise exception 'Not found';
  end if;
  return query
  with sh as (
    select o.id, o.freelancer_id, r.labor_org, coalesce(o.call_time, r.call_time) call_time
    from public.offers o join public.staffing_requests r on r.id = o.request_id
    where o.event_id = p_event and o.status = 'confirmed' and (labs is null or r.labor_org = any(labs))),
  gl as (select l.qty, l.status, l.note, it.name from public.gear_lines l join public.inventory_items it on it.id = l.item_id where l.event_id = p_event and office),
  rent as (select ro.quote_total from public.rental_offers ro join public.rental_requests rr on rr.id = ro.request_id
    where rr.event_id = p_event and office and ro.status in ('accepted','delivered','returned'))
  select
    (select count(distinct freelancer_id)::int from sh),
    (select count(*)::int from sh),
    (select coalesce(sum(w.hours), 0) from public.worked_hours w where w.offer_id in (select id from sh) and w.status = 'approved'),
    (select count(*)::int from public.worked_hours w where w.offer_id in (select id from sh) and w.status = 'submitted'),
    (select count(*)::int from public.attendance a join sh on sh.id = a.offer_id where a.time_in > sh.call_time + interval '5 minutes'),
    (select coalesce(sum(qty), 0)::int from gl),
    (select coalesce(sum(qty), 0)::int from gl where status = 'returned'),
    (select coalesce(sum(qty), 0)::int from gl where status = 'damaged'),
    (select string_agg(qty || ' x ' || name || coalesce(': ' || note, ''), '; ') from gl where status = 'damaged'),
    (select count(*)::int from rent),
    (select coalesce(sum(quote_total), 0) from rent),
    (select coalesce(sum(i.total), 0) from public.labor_invoices i where i.event_id = p_event and i.status <> 'void' and (labs is null or i.labor_org = any(labs))),
    case when office then (select coalesce(sum(q.amount), 0) from public.quotes q where q.event_id = p_event and q.status = 'approved') end;
end $$;

create or replace function public.remember_notes(p_event uuid)
returns table(from_event uuid, from_name text, from_date date, match text, author_name text, mine boolean, remember text, improve text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or public.event_role(p_event) is null then raise exception 'Not found'; end if;
  return query
    select x.id, x.name, coalesce(x.end_date, x.start_date),
      case when e.venue is not null and lower(trim(x.venue)) = lower(trim(e.venue)) and lower(coalesce(x.city, '')) = lower(coalesce(e.city, '')) then 'Same venue' else 'Same client' end,
      p.full_name, n.author = auth.uid(), n.remember, n.improve
    from public.show_notes n join public.events x on x.id = n.event_id left join public.profiles p on p.id = n.author
    where x.id <> p_event and coalesce(x.end_date, x.start_date) < e.start_date
      and (n.author = auth.uid() or (n.shared and public.is_member(n.share_org)))
      and (nullif(trim(n.remember), '') is not null or nullif(trim(n.improve), '') is not null)
      and ((e.venue is not null and lower(trim(x.venue)) = lower(trim(e.venue)) and lower(coalesce(x.city, '')) = lower(coalesce(e.city, '')))
        or (e.planner_org is not null and x.planner_org = e.planner_org))
    order by coalesce(x.end_date, x.start_date) desc, n.updated_at desc
    limit 12;
end $$;

revoke execute on function public.show_recap(uuid), public.remember_notes(uuid) from public, anon;
grant execute on function public.show_recap(uuid), public.remember_notes(uuid) to authenticated;
