
create or replace function public.is_production_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind = 'production');
$$;

alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id))
  or (kind = 'labor' and public.is_production_user())
);

create or replace function public.enforce_pilot_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pilot_invites i where lower(i.email) = lower(new.email)) then
    raise exception 'MAVS pilot is invite-only: % has not been invited', new.email using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.accept_pilot_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.pilot_invites;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  insert into public.profiles (id, full_name, email) values (new.id, coalesce(inv.full_name, split_part(new.email,'@',1)), new.email)
    on conflict (id) do nothing;
  if inv.org_id is not null then
    insert into public.memberships (org_id, user_id, role) values (inv.org_id, new.id, inv.role) on conflict do nothing;
  end if;
  if inv.freelancer_of is not null then
    insert into public.labor_roster (labor_org, user_id) values (inv.freelancer_of, new.id) on conflict do nothing;
  end if;
  update public.pilot_invites set accepted_at = now() where email = inv.email;
  return new;
end $$;

create trigger pilot_invite_gate before insert on auth.users for each row execute function public.enforce_pilot_invite();
create trigger pilot_invite_accept after insert on auth.users for each row execute function public.accept_pilot_invite();

create or replace function public.create_invite(p_email text, p_full_name text, p_org uuid, p_as_freelancer boolean, p_role text default 'member')
returns void language plpgsql security definer set search_path = '' as $$
declare k public.org_kind;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only an org admin can invite people'; end if;
  select kind into k from public.orgs where id = p_org;
  if p_as_freelancer and k <> 'labor' then raise exception 'Only labor companies invite freelancers'; end if;
  if p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  insert into public.pilot_invites (email, full_name, org_id, role, freelancer_of, invited_by)
  values (lower(trim(p_email)), nullif(trim(p_full_name),''),
          case when p_as_freelancer then null else p_org end,
          case when p_role = 'admin' then 'admin' else 'member' end,
          case when p_as_freelancer then p_org else null end, auth.uid())
  on conflict (email) do nothing;
  if not found then raise exception 'That email is already invited'; end if;
end $$;

create or replace function public.approve_quote(p_quote uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or public.event_role(q.event_id) is distinct from 'planner' then raise exception 'Only the event planner can approve this quote'; end if;
  if q.status <> 'sent' then raise exception 'Quote is already %', q.status; end if;
  update public.quotes set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_quote;
  update public.events set status = 'approved' where id = q.event_id;
  perform public.log_activity(q.event_id, 'quote_approved', q.title);
end $$;

create or replace function public.route_staffing(p_request uuid, p_labor_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; ev public.events;
begin
  select * into r from public.staffing_requests where id = p_request for update;
  if r.id is null or public.event_role(r.event_id) is distinct from 'production' then raise exception 'Only the production company can route staffing'; end if;
  if not exists (select 1 from public.quotes where event_id = r.event_id and status = 'approved') then raise exception 'The quote must be approved before staffing is routed'; end if;
  if not exists (select 1 from public.orgs where id = p_labor_org and kind = 'labor') then raise exception 'Choose a labor company'; end if;
  if r.status <> 'draft' then raise exception 'This position was already routed'; end if;
  select * into ev from public.events where id = r.event_id;
  if ev.labor_org is not null and ev.labor_org <> p_labor_org then raise exception 'This event is already staffed by another labor company'; end if;
  update public.events set labor_org = p_labor_org, status = 'staffing' where id = r.event_id;
  update public.staffing_requests set labor_org = p_labor_org, status = 'routed', routed_by = auth.uid(), routed_at = now() where id = p_request;
  perform public.log_activity(r.event_id, 'staffing_routed', r.position);
end $$;

create or replace function public.send_offer(p_request uuid, p_freelancer uuid, p_pay numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; oid uuid;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can send offers'; end if;
  if r.status = 'draft' then raise exception 'This position has not been routed yet'; end if;
  if not exists (select 1 from public.labor_roster where labor_org = r.labor_org and user_id = p_freelancer) then raise exception 'That person is not on your crew list'; end if;
  if p_pay is null or p_pay <= 0 then raise exception 'Enter a pay rate'; end if;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by) values (p_request, r.event_id, p_freelancer, auth.uid())
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid()
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, 'offer_sent', r.position);
  return oid;
end $$;

create or replace function public.respond_offer(p_offer uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; n int := 0;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null or o.freelancer_id <> auth.uid() then raise exception 'This offer is not yours'; end if;
  if o.status <> 'sent' then raise exception 'You already answered this offer'; end if;
  select * into r from public.staffing_requests where id = o.request_id for update;
  if p_accept then
    select count(*) into n from public.offers where request_id = r.id and status = 'confirmed';
    if n >= r.headcount then raise exception 'This position has already been filled'; end if;
  end if;
  update public.offers set status = case when p_accept then 'confirmed' else 'declined' end, responded_at = now() where id = p_offer;
  if p_accept and n + 1 >= r.headcount then update public.staffing_requests set status = 'filled' where id = r.id; end if;
  perform public.log_activity(o.event_id, case when p_accept then 'offer_confirmed' else 'offer_declined' end, r.position);
end $$;

create or replace function public.create_staffing_request(p_event uuid, p_position text, p_date date, p_call time, p_hours numeric, p_headcount int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if public.event_role(p_event) is distinct from 'production' then raise exception 'Only the production company can add positions'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount)
  values (p_event, trim(p_position), p_date, p_call, coalesce(p_hours,10), greatest(coalesce(p_headcount,1),1)) returning id into rid;
  return rid;
end $$;

create or replace function public.event_roster(p_event uuid)
returns table (offer_id uuid, "position" text, work_date date, call_time time, hours numeric, crew_name text, status text, responded_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_role text := public.event_role(p_event);
begin
  if v_role is null then raise exception 'Not found'; end if;
  return query
    select o.id, s.position, s.work_date, s.call_time, s.hours, p.full_name, o.status, o.responded_at
    from public.offers o join public.staffing_requests s on s.id = o.request_id
    left join public.profiles p on p.id = o.freelancer_id
    where o.event_id = p_event and (o.status = 'confirmed' or v_role in ('production','labor'))
    order by s.work_date, s.call_time, s.position;
end $$;

create or replace function public.labor_companies() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name from public.orgs o where o.kind = 'labor' and public.is_production_user() order by o.name;
$$;

create or replace function public.file_access(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_write
    then coalesce(public.event_role(public.safe_uuid(split_part(p_name,'/',1))) in ('planner','production','labor'), false)
    else coalesce(public.can_view_event(public.safe_uuid(split_part(p_name,'/',1))), false) end;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.log_activity(uuid, text, text) from authenticated;
revoke execute on function public.enforce_pilot_invite() from authenticated;
revoke execute on function public.accept_pilot_invite() from authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('event-files', 'event-files', false, 20971520)
  on conflict (id) do nothing;

create policy event_files_read on storage.objects for select to authenticated using (bucket_id = 'event-files' and public.file_access(name, false));
create policy event_files_write on storage.objects for insert to authenticated with check (bucket_id = 'event-files' and public.file_access(name, true));
