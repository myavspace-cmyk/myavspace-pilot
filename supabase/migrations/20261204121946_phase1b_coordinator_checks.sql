-- Phase 1b: in-house crew tools are for labor coordinators only.
-- When a share is kept in-house (labor_org = the production company), suggested crew, call changes,
-- hours review and gig posting now need a labor coordinator (company admin or Labor department),
-- not any production member. Outside providers are unchanged.

CREATE OR REPLACE FUNCTION public.change_call(p_offer uuid, p_call time without time zone, p_hours numeric, p_location text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.offers; r public.staffing_requests;
begin
  select * into o from public.offers where id = p_offer for update;
  if o.id is null then raise exception 'Booking not found'; end if;
  select * into r from public.staffing_requests where id = o.request_id;
  if r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the labor company can change a call'; end if;
  if exists (select 1 from public.orgs where id = r.labor_org and kind = 'production') and not public.is_labor_coordinator(r.labor_org) then
    raise exception 'Only your labor coordinators can manage in-house crew';
  end if;
  if o.status <> 'confirmed' then raise exception 'Only confirmed bookings can be changed'; end if;
  if p_call is null or coalesce(p_hours, 0) <= 0 then raise exception 'Enter the new call time and hours'; end if;
  update public.call_changes set response = 'superseded', responded_at = now() where offer_id = p_offer and response = 'pending';
  insert into public.call_changes (offer_id, event_id, prev_call, prev_hours, prev_location, new_call, new_hours, new_location, reason, changed_by)
  values (p_offer, o.event_id,
    coalesce(o.confirmed_call, o.call_time, r.call_time), coalesce(o.confirmed_hours, o.hours, r.hours), coalesce(o.confirmed_location, o.location),
    p_call, p_hours, nullif(trim(p_location), ''), nullif(trim(p_reason), ''), auth.uid());
  update public.offers set
    confirmed_call = coalesce(confirmed_call, call_time, r.call_time),
    confirmed_hours = coalesce(confirmed_hours, hours, r.hours),
    confirmed_location = coalesce(confirmed_location, location),
    call_time = p_call, hours = p_hours, location = nullif(trim(p_location), ''), change_pending = true
  where id = p_offer;
  perform public.log_activity(o.event_id, 'call_changed', r.position);
end $function$;

CREATE OR REPLACE FUNCTION public.publish_gig(p_request uuid, p_rate numeric, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.staffing_requests; gid uuid;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can post this gig'; end if;
  if exists (select 1 from public.orgs where id = r.labor_org and kind = 'production') and not public.is_labor_coordinator(r.labor_org) then
    raise exception 'Only your labor coordinators can manage in-house crew';
  end if;
  if r.status <> 'routed' then raise exception 'Only open, routed positions can be posted as gigs'; end if;
  if coalesce(p_rate, 0) <= 0 then raise exception 'Enter the hourly rate you will pay'; end if;
  insert into public.gigs (request_id, event_id, labor_org, rate, notes, created_by)
  values (p_request, r.event_id, r.labor_org, p_rate, nullif(left(trim(p_notes), 600), ''), auth.uid())
  on conflict (request_id) do update set rate = excluded.rate, notes = excluded.notes, status = 'open'
  returning id into gid;
  perform public.log_activity(r.event_id, 'gig_posted', r.position);
  return gid;
end $function$;

CREATE OR REPLACE FUNCTION public.review_hours(p_offer uuid, p_approve boolean, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.staffing_requests;
begin
  select s.* into r from public.offers o join public.staffing_requests s on s.id = o.request_id where o.id = p_offer;
  if r.id is null or not public.is_member(r.labor_org) then raise exception 'Only the labor company can review hours'; end if;
  if exists (select 1 from public.orgs where id = r.labor_org and kind = 'production') and not public.is_labor_coordinator(r.labor_org) then
    raise exception 'Only your labor coordinators can manage in-house crew';
  end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Say what needs correcting'; end if;
  update public.worked_hours set status = case when p_approve then 'approved' else 'correction' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
  where offer_id = p_offer and status = 'submitted';
  if not found then raise exception 'There are no submitted hours to review'; end if;
  perform public.log_activity(r.event_id, case when p_approve then 'hours_approved' else 'hours_correction' end, r.position);
end $function$;

CREATE OR REPLACE FUNCTION public.staffing_matches(p_request uuid)
 RETURNS TABLE(user_id uuid, full_name text, city text, has_position boolean, is_preferred boolean, preferred_label text, level text, years numeric, level_ok boolean, quals_ok boolean, missing_certs text[], missing_skills text[], conflict text, same_city boolean, score integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_r public.staffing_requests; v_city text;
begin
  select * into v_r from public.staffing_requests where id = p_request;
  if v_r.id is null or v_r.labor_org is null or not public.is_member(v_r.labor_org) then raise exception 'Only the assigned labor company can see matches'; end if;
  if exists (select 1 from public.orgs where id = v_r.labor_org and kind = 'production') and not public.is_labor_coordinator(v_r.labor_org) then
    raise exception 'Only your labor coordinators can manage in-house crew';
  end if;
  select e.city into v_city from public.events e where e.id = v_r.event_id;
  return query
  with base as (
    select lr.user_id, p.full_name, p.city,
      up.position_id is not null as has_pos, coalesce(up.is_preferred, false) as is_pref, up.level as lvl, up.years as yrs,
      (select case when lower(ap.acronym) = lower(ap.title) then ap.title else ap.acronym || ' — ' || ap.title end
         from public.user_positions u2 join public.av_positions ap on ap.id = u2.position_id
        where u2.user_id = lr.user_id and u2.is_preferred and u2.removed_at is null limit 1) as pref_label,
      (v_r.position_id is null or public.meets_position_requirements(lr.user_id, v_r.position_id)) as q_ok,
      array(select c.name from public.av_certifications c where c.id = any(v_r.req_certs)
              and not exists (select 1 from public.user_certifications uc where uc.user_id = lr.user_id and uc.certification_id = c.id
                                and uc.removed_at is null and uc.status = 'verified' and (uc.expires_on is null or uc.expires_on >= public.pilot_today()))
             order by c.name) as miss_c,
      array(select s.name from public.av_skills s where s.id = any(v_r.req_skills)
              and not exists (select 1 from public.user_skills us where us.user_id = lr.user_id and us.skill_id = s.id and us.removed_at is null)
             order by s.name) as miss_s,
      (select string_agg(distinct ev.name, ', ') from public.offers o join public.staffing_requests r2 on r2.id = o.request_id join public.events ev on ev.id = r2.event_id
        where o.freelancer_id = lr.user_id and o.status in ('sent','confirmed') and r2.work_date = v_r.work_date and r2.id <> v_r.id) as conf
    from public.labor_roster lr
    join public.profiles p on p.id = lr.user_id
    left join public.user_positions up on up.user_id = lr.user_id and up.position_id = v_r.position_id and up.removed_at is null
    where lr.labor_org = v_r.labor_org
  )
  select b.user_id, b.full_name, b.city, b.has_pos, b.is_pref, b.pref_label, b.lvl, b.yrs,
    (v_r.min_level is null or (b.has_pos and coalesce(array_position(array['entry','intermediate','advanced','expert'], b.lvl), 0) >= array_position(array['entry','intermediate','advanced','expert'], v_r.min_level))) as lvl_ok,
    (b.q_ok and cardinality(b.miss_c) = 0) as quals,
    b.miss_c, b.miss_s, b.conf,
    (v_city is not null and b.city is not null and lower(b.city) like '%' || lower(split_part(v_city, ',', 1)) || '%') as samecity,
    (case when b.has_pos then 1000 else 0 end
     + case when b.conf is null then 500 else 0 end
     + case when b.q_ok and cardinality(b.miss_c) = 0 then 250 else 0 end
     + case when v_r.min_level is null or (b.has_pos and coalesce(array_position(array['entry','intermediate','advanced','expert'], b.lvl), 0) >= array_position(array['entry','intermediate','advanced','expert'], v_r.min_level)) then 100 else 0 end
     + case when cardinality(v_r.req_skills) = 0 then 50 else (50 * (cardinality(v_r.req_skills) - cardinality(b.miss_s)) / cardinality(v_r.req_skills)) end
     + case when b.is_pref then 25 else 0 end
     + case when v_city is not null and b.city is not null and lower(b.city) like '%' || lower(split_part(v_city, ',', 1)) || '%' then 10 else 0 end)::integer
  from base b
  order by 15 desc, b.full_name;
end $function$;

-- Take someone off the in-house crew (they stay in the company; past bookings are kept).
create or replace function public.remove_team_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  if not (public.is_org_admin(p_org) or public.is_labor_coordinator(p_org)) then raise exception 'Only a company admin or labor coordinator can manage the team'; end if;
  update public.labor_roster set staff = false where labor_org = p_org and user_id = p_user and staff;
  if not found then raise exception 'That person is not on your in-house crew'; end if;
end $function$;
revoke execute on function public.remove_team_member(uuid, uuid) from public, anon;
grant execute on function public.remove_team_member(uuid, uuid) to authenticated;
