-- Phase 1d: move existing pilot shows to the multi-team setup (one-time data fix, safe to re-run).
-- Shows already store the labor company on each staffing share, so most need no change. This fixes:
-- 1. A share whose crew offers were all sent by a different outside company than the one it's assigned to
--    (on live: Northwind Partner Summit, A1 assigned to MAVS Ventures but booked by Coastline Crew Co).
--    The share moves to the company that actually booked the crew, so it can manage those offers.
-- 2. events.labor_org (kept only for older screens) is set to an outside company still on the show, or cleared.
-- No notifications are sent (share status doesn't change).

with fix as (
  select s.id, min(m.org_id::text)::uuid as new_org
  from public.staffing_requests s
  join public.events e on e.id = s.event_id
  join public.offers o on o.request_id = s.id and o.status <> 'declined'
  join public.memberships m on m.user_id = o.sent_by
  join public.orgs x on x.id = m.org_id and x.kind = 'labor'
  where s.status <> 'draft' and s.labor_org is not null and s.labor_org <> e.production_org
    and not exists (select 1 from public.offers o2 join public.memberships m2 on m2.user_id = o2.sent_by and m2.org_id = s.labor_org
                    where o2.request_id = s.id and o2.status <> 'declined')
  group by s.id
  having count(distinct m.org_id) = 1
)
update public.staffing_requests s set labor_org = fix.new_org from fix where s.id = fix.id;

update public.events e set labor_org = (
    select x.labor_org from public.staffing_requests x join public.orgs o on o.id = x.labor_org
    where x.event_id = e.id and o.kind = 'labor' and x.status <> 'draft' order by x.routed_at nulls last limit 1)
where e.labor_org is distinct from (
    select x.labor_org from public.staffing_requests x join public.orgs o on o.id = x.labor_org
    where x.event_id = e.id and o.kind = 'labor' and x.status <> 'draft' order by x.routed_at nulls last limit 1)
  and (e.labor_org is null or not exists (select 1 from public.staffing_requests x
    where x.event_id = e.id and x.labor_org = e.labor_org and x.status <> 'draft'));
