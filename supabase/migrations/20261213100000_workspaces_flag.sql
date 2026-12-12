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

-- Workspace write binding: which of the CALLER'S companies a record belongs to, for the side the action acts as.
-- The app requires the active workspace company to be in this list before a record write. It reveals nothing beyond the
-- caller's own memberships (results are filtered by is_member), except kind 'assignment' (see below).
create or replace function public.ws_target_orgs(p_kind text, p_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare o uuid[]; ev uuid;
begin
  if (select auth.uid()) is null then return '{}'; end if;
  case p_kind
    when 'kit' then select array[org_id] into o from public.kits where id = p_id;
    when 'task' then select array[org_id] into o from public.tasks where id = p_id;
    when 'post' then select array[org_id] into o from public.posts where id = p_id;
    when 'job' then select array[org_id] into o from public.jobs where id = p_id;
    when 'class' then select array[org_id] into o from public.classes where id = p_id;
    when 'gig' then select array[labor_org] into o from public.gigs where id = p_id;
    when 'crew_invoice_labor' then select array[labor_org] into o from public.crew_invoices where id = p_id;
    when 'evaluation' then select array[org_id] into o from public.evaluation_requests where id = p_id;
    when 'rental_request_event' then select array[production_org] into o from public.events where id = p_id;
    when 'rental_request' then select array[renter_org] into o from public.rental_requests where id = p_id;
    when 'rental_offer_vendor' then select array[vendor_org] into o from public.rental_offers where id = p_id;
    when 'rental_offer_renter' then select array[r.renter_org] into o from public.rental_offers x join public.rental_requests r on r.id = x.request_id where x.id = p_id;
    when 'labor_invoice_labor' then select array[labor_org] into o from public.labor_invoices where id = p_id;
    when 'labor_invoice_production' then select array[production_org] into o from public.labor_invoices where id = p_id;
    when 'quote_request_production' then select array[production_org] into o from public.quote_requests where id = p_id;
    when 'quote_request_planner' then select array[b.planner_org] into o from public.quote_requests q join public.briefs b on b.id = q.brief_id where q.id = p_id;
    when 'brief' then select array[planner_org] into o from public.briefs where id = p_id;
    -- Assignment actions (respond to an offer, hours): the labor company that staffed the offer, only for the caller's
    -- own offer. Not membership-filtered: a freelancer is not a member of the company that hired them.
    when 'assignment' then
      select array[r.labor_org] into o from public.offers x join public.staffing_requests r on r.id = x.request_id
       where x.id = p_id and x.freelancer_id = (select auth.uid());
      return coalesce(o, '{}');
    -- Show-scoped records: every company involved in the record's show (planner, production, staffing labor companies).
    when 'event', 'quote', 'change', 'invoice', 'gear_section', 'gear_line', 'staffing_request', 'offer' then
      ev := case p_kind
        when 'event' then p_id
        when 'quote' then (select event_id from public.quotes where id = p_id)
        when 'change' then (select event_id from public.change_requests where id = p_id)
        when 'invoice' then (select event_id from public.invoices where id = p_id)
        when 'gear_section' then (select event_id from public.gear_sections where id = p_id)
        when 'gear_line' then (select event_id from public.gear_lines where id = p_id)
        when 'staffing_request' then (select event_id from public.staffing_requests where id = p_id)
        when 'offer' then (select event_id from public.offers where id = p_id) end;
      select array_agg(distinct x) into o from (
        select planner_org as x from public.events where id = ev union select production_org from public.events where id = ev
        union select labor_org from public.staffing_requests where event_id = ev and labor_org is not null) s where x is not null;
    else raise exception 'Unknown record kind';
  end case;
  return coalesce((select array_agg(x) from unnest(o) x where x is not null and public.is_member(x)), '{}');
end $$;
revoke execute on function public.ws_target_orgs(text, uuid) from public, anon;
grant execute on function public.ws_target_orgs(text, uuid) to authenticated;
