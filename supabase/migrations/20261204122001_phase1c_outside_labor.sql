-- Phase 1c: outside labor companies and notifications.
-- * Staffing notices for in-house shares and hand-backs go to labor coordinators only, not every production member.
-- * To-do lists: "Send staffing" is for coordinators; crew to-dos for in-house shares are for coordinators;
--   outside companies keep theirs.
-- * A company that hands back everything it had on a show drops off that show.

-- Who books crew for a share: any member of an outside company, or the production company's labor coordinators.
create or replace function public.handles_crew(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_org is null then false
    when exists (select 1 from public.orgs o where o.id = p_org and o.kind = 'production') then public.is_labor_coordinator(p_org)
    else public.is_member(p_org) end;
$$;
revoke execute on function public.handles_crew(uuid) from public, anon;
grant execute on function public.handles_crew(uuid) to authenticated;

-- Notices for a production company's labor coordinators (admins and the Labor department).
create or replace function public.notify_coordinators(p_org uuid, p_event uuid, p_kind text, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, p_kind, left(p_title, 240), p_link from public.memberships m
  where p_org is not null and m.org_id = p_org and (m.role = 'admin' or m.department = 'labor') and m.user_id is distinct from auth.uid();
$$;
revoke execute on function public.notify_coordinators(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function public.trg_staffing_notify() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare e public.events;
begin
  if new.status = 'routed' and old.status is distinct from 'routed' then
    select * into e from public.events where id = new.event_id;
    if new.labor_org = e.production_org then
      perform public.notify_coordinators(new.labor_org, new.event_id, 'staffing', 'In-house staffing: ' || new.position || ' x' || new.headcount || ' · ' || e.name, '/events/' || new.event_id);
    else
      perform public.notify_org(new.labor_org, new.event_id, 'staffing', 'New staffing request: ' || new.position || ' x' || new.headcount || ' · ' || e.name, '/events/' || new.event_id);
    end if;
  end if;
  return new;
end $function$;

create or replace function public.release_staffing(p_request uuid, p_count int, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $function$
declare r public.staffing_requests; ev public.events; v_active int; v_confirmed int; v_back uuid; v_org text;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the company working this position can hand it back'; end if;
  if r.status = 'draft' then raise exception 'This position has not been sent to you'; end if;
  select * into ev from public.events where id = r.event_id;
  select count(*) filter (where status in ('sent','confirmed')), count(*) filter (where status = 'confirmed')
    into v_active, v_confirmed from public.offers where request_id = p_request;
  if p_count is null or p_count < 1 or p_count > r.headcount - v_active then
    raise exception 'You can hand back up to % (people already offered or booked stay with you)', r.headcount - v_active;
  end if;
  select name into v_org from public.orgs where id = r.labor_org;
  if p_count = r.headcount then
    -- Nothing booked or offered: the whole share goes back as it is.
    update public.staffing_requests set status = 'draft', labor_org = null, routed_by = null, routed_at = null,
      returned_by_org = r.labor_org, returned_note = nullif(left(trim(coalesce(p_note, '')), 500), ''), returned_at = now()
      where id = p_request;
    v_back := p_request;
  else
    update public.staffing_requests set headcount = headcount - p_count,
      status = case when v_confirmed >= headcount - p_count then 'filled' else status end
      where id = p_request;
    insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, status, change_id,
      position_id, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities, split_from,
      returned_by_org, returned_note, returned_at)
    values (r.event_id, r.position, r.work_date, r.call_time, r.hours, p_count, 'draft', r.change_id,
      r.position_id, r.min_level, r.req_skills, r.req_certs, r.assignment_type, r.room, r.extra_responsibilities, r.id,
      r.labor_org, nullif(left(trim(coalesce(p_note, '')), 500), ''), now())
    returning id into v_back;
  end if;
  perform public.log_activity(r.event_id, 'staffing_returned', r.position || ' x' || p_count || ' from ' || coalesce(v_org, 'labor'));
  -- A company that no longer has any share on the show drops off it (events.labor_org is kept only for older screens).
  if ev.labor_org = r.labor_org and not exists (select 1 from public.staffing_requests x where x.event_id = r.event_id and x.labor_org = r.labor_org and x.status <> 'draft') then
    update public.events set labor_org = (select x.labor_org from public.staffing_requests x join public.orgs o on o.id = x.labor_org
      where x.event_id = r.event_id and o.kind = 'labor' and x.status <> 'draft' order by x.routed_at nulls last limit 1)
    where id = r.event_id;
  end if;
  perform public.notify_coordinators(ev.production_org, r.event_id, 'staffing_returned',
    coalesce(v_org, 'A labor company') || ' handed back ' || p_count || ' ' || r.position || ' · ' || ev.name, '/events/' || r.event_id);
  return v_back;
end $function$;

CREATE OR REPLACE FUNCTION public.action_items()
 RETURNS TABLE(kind text, title text, event_name text, link text, due date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (select auth.uid() uid, public.pilot_today() today)
  select 'offer', 'Answer booking offer: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'sent' and r.work_date >= me.today
  union all
  select 'call_change', 'Answer call change: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and o.change_pending
  union all
  select 'hours_fix', 'Fix your worked hours', e.name, '/schedule?v=agenda', null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.events e on e.id = w.event_id, me
    where o.freelancer_id = me.uid and w.status = 'correction'
  union all
  select 'hours_due', 'Submit worked hours: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and r.work_date < me.today
      and not exists (select 1 from public.worked_hours w where w.offer_id = o.id)
  union all
  select 'quote', 'Review quote: ' || q.title || ' rev ' || q.rev, e.name, '/events/' || e.id || '/money', q.valid_until
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'sent' and public.is_member(e.planner_org)
  union all
  select 'change', 'Review change: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status = 'proposed' and public.is_member(e.planner_org)
  union all
  select 'invoice', 'Invoice to pay: ' || i.number, e.name, '/events/' || e.id || '/money', i.due_date
    from public.invoices i join public.events e on e.id = i.event_id, me
    where i.status = 'sent' and public.is_member(e.planner_org)
  union all
  select 'quote_fix', 'Revise quote: ' || q.title, e.name, '/events/' || e.id || '/money', null::date
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'changes' and public.is_member(e.production_org)
  union all
  select 'change_prep', 'Prepare change revision: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status in ('requested','revisions') and public.is_member(e.production_org)
  union all
  select 'route', case when r.returned_by_org is not null then 'Resend handed-back spots: ' else 'Send staffing: ' end || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'draft' and public.is_labor_coordinator(e.production_org)
      and exists (select 1 from public.quotes q where q.event_id = e.id and q.status = 'approved')
  union all
  select 'staff', 'Send an offer: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.handles_crew(r.labor_org) and r.work_date >= me.today
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
  union all
  select 'replace', 'Send a replacement: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.handles_crew(r.labor_org)
      and exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
  union all
  select 'hours_review', 'Review worked hours', e.name, '/events/' || e.id, null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = w.event_id, me
    where w.status = 'submitted' and public.handles_crew(r.labor_org)
  union all
  select 'checkin', 'Check in crew', e.name, '/events/' || e.id, l.work_date
    from public.show_leads l join public.events e on e.id = l.event_id, me
    where l.lead_user = me.uid and l.work_date between me.today and me.today + 1
 
  union all
  select 'gig_apps', 'Review gig applicants: ' || r.position, e.name, '/gigs', r.work_date
    from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id, me
    where g.status = 'open' and public.handles_crew(g.labor_org)
      and exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.status = 'applied')

  union all
  select 'qr_answer', 'Answer quote request: ' || b.title, b.title, '/requests', b.deadline
    from public.quote_requests q join public.briefs b on b.id = q.brief_id, me
    where q.status = 'requested' and b.status = 'open' and public.is_member(q.production_org)
  union all
  select 'qr_compare', 'Compare quotes: ' || b.title, b.title, '/requests', b.deadline
    from public.briefs b, me
    where b.status = 'open' and public.is_member(b.planner_org)
      and exists (select 1 from public.quote_requests q where q.brief_id = b.id and q.status = 'quoted')

  union all
  select 'task_due', 'Task: ' || t.title, coalesce(e.name, o.name), '/tasks', t.due
    from public.tasks t join public.orgs o on o.id = t.org_id left join public.events e on e.id = t.event_id, me
    where t.owner = me.uid and t.removed_at is null and not t.done and t.due is not null and t.due <= me.today + 1
 order by 5 nulls last, 2;
$function$;

-- Show activity: outside companies and crew see staffing and crew moves only when someone from their own
-- company (or they themselves) made them, so one labor company can't see what another was sent.
alter policy activity_select on public.activity using (
  public.can_view_event(event_id) and (
    public.event_role(event_id) in ('planner', 'production')
    or action not in ('staffing_routed', 'staffing_returned', 'offer_sent', 'gig_posted', 'call_changed',
                      'call_change_accepted', 'crew_unavailable', 'hours_submitted', 'lead_assigned')
    or actor = (select auth.uid())
    or exists (select 1 from public.memberships m1 join public.memberships m2 on m2.org_id = m1.org_id
               join public.orgs o on o.id = m1.org_id
               where m1.user_id = (select auth.uid()) and m2.user_id = activity.actor and o.kind = 'labor'))
);
