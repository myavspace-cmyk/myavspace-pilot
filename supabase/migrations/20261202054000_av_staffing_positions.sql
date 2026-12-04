-- Master AV Position Directory step 4: position-based staffing requests, ranked matches for the
-- labor company, and a verified-certification gate on offers for safety-sensitive positions.

create or replace function public.create_position_request(
  p_event uuid, p_position_id uuid, p_date date, p_call time, p_hours numeric, p_headcount integer,
  p_min_level text, p_req_skills uuid[], p_req_certs uuid[], p_assignment_type text, p_room text, p_extra text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_pos public.av_positions; v_id uuid;
begin
  if public.event_role(p_event) is distinct from 'production' then raise exception 'Only the production company can add positions'; end if;
  select * into v_pos from public.av_positions where id = p_position_id;
  if v_pos.id is null then raise exception 'Choose a position from the directory'; end if;
  if not v_pos.active then raise exception 'That position is no longer active in the directory'; end if;
  if nullif(p_min_level, '') is not null and p_min_level not in ('entry','intermediate','advanced','expert') then raise exception 'Unknown experience level'; end if;
  if nullif(p_assignment_type, '') is not null and p_assignment_type not in ('load_in','setup','rehearsal','show','standby','strike','prep') then raise exception 'Unknown assignment type'; end if;
  insert into public.staffing_requests (event_id, position, position_id, work_date, call_time, hours, headcount, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities)
  values (p_event,
    case when lower(v_pos.acronym) = lower(v_pos.title) then v_pos.title else v_pos.acronym || ' — ' || v_pos.title end,
    v_pos.id, p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1),
    nullif(p_min_level, ''),
    coalesce((select array_agg(s.id) from public.av_skills s where s.id = any(coalesce(p_req_skills, '{}'))), '{}'),
    coalesce((select array_agg(c.id) from public.av_certifications c where c.id = any(coalesce(p_req_certs, '{}'))), '{}'),
    nullif(p_assignment_type, ''), nullif(left(trim(coalesce(p_room, '')), 120), ''), nullif(left(trim(coalesce(p_extra, '')), 1000), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.create_position_request(uuid, uuid, date, time, numeric, integer, text, uuid[], uuid[], text, text, text) from public, anon;
grant execute on function public.create_position_request(uuid, uuid, date, time, numeric, integer, text, uuid[], uuid[], text, text, text) to authenticated;

-- Ranked crew matches for one routed position (assigned labor company only).
-- Priority: position, availability, verified qualifications, level, skills, preferred position, location.
create or replace function public.staffing_matches(p_request uuid)
returns table (user_id uuid, full_name text, city text, has_position boolean, is_preferred boolean, preferred_label text,
  level text, years numeric, level_ok boolean, quals_ok boolean, missing_certs text[], missing_skills text[],
  conflict text, same_city boolean, score integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_r public.staffing_requests; v_city text;
begin
  select * into v_r from public.staffing_requests where id = p_request;
  if v_r.id is null or v_r.labor_org is null or not public.is_member(v_r.labor_org) then raise exception 'Only the assigned labor company can see matches'; end if;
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
end $$;
revoke all on function public.staffing_matches(uuid) from public, anon;
grant execute on function public.staffing_matches(uuid) to authenticated;

-- Offers: safety-sensitive positions need a verified, unexpired certification. Nothing auto-confirms;
-- the technician still accepts or declines.
create or replace function public.send_offer(p_request uuid, p_freelancer uuid, p_pay numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; oid uuid; prev public.offers; v_pos public.av_positions;
begin
  select * into r from public.staffing_requests where id = p_request;
  if r.id is null or r.labor_org is null or not public.is_member(r.labor_org) then raise exception 'Only the assigned labor company can send offers'; end if;
  if r.status = 'draft' then raise exception 'This position has not been routed yet'; end if;
  if r.status = 'filled' then raise exception 'This position is already filled'; end if;
  if not exists (select 1 from public.labor_roster where labor_org = r.labor_org and user_id = p_freelancer) then raise exception 'That person is not on your crew list'; end if;
  if p_pay is null or p_pay <= 0 then raise exception 'Enter a pay rate'; end if;
  if r.position_id is not null then
    select * into v_pos from public.av_positions where id = r.position_id;
    if v_pos.qualification_required and not public.meets_position_requirements(p_freelancer, r.position_id) then
      raise exception '% requires a verified certification before booking. Self-reported certifications do not count.', r.position;
    end if;
  end if;
  select * into prev from public.offers where request_id = p_request and status = 'unavailable' and freelancer_id <> p_freelancer order by responded_at desc nulls last limit 1;
  insert into public.offers (request_id, event_id, freelancer_id, sent_by, call_time, hours, location, replaces)
  values (p_request, r.event_id, p_freelancer, auth.uid(), prev.call_time, prev.hours, prev.location, prev.id)
    on conflict (request_id, freelancer_id) do update set status = 'sent', sent_at = now(), responded_at = null, sent_by = auth.uid(),
      call_time = excluded.call_time, hours = excluded.hours, location = excluded.location, replaces = excluded.replaces, change_pending = false
    returning id into oid;
  insert into public.offer_pay (offer_id, pay_rate) values (oid, p_pay) on conflict (offer_id) do update set pay_rate = excluded.pay_rate;
  perform public.log_activity(r.event_id, case when prev.id is null then 'offer_sent' else 'replacement_offer_sent' end, r.position);
  return oid;
end $$;

-- Position requirements for gigs: open gigs for anyone signed in, or any gig of your own labor company.
create or replace function public.gig_requirements(p_gigs uuid[])
returns table (gig_id uuid, position_id uuid, overview text, qualification_note text, qualification_required boolean, min_level text,
  assignment_type text, room text, extra text, skills text[], certs text[])
language sql stable security definer set search_path = '' as $$
  select g.id, r.position_id, ap.overview, ap.qualification_note, coalesce(ap.qualification_required, false), r.min_level,
    r.assignment_type, r.room, r.extra_responsibilities,
    array(select s.name from public.av_skills s where s.id = any(r.req_skills) order by s.name),
    array(select c.name from public.av_certifications c where c.id = any(r.req_certs) order by c.name)
  from public.gigs g join public.staffing_requests r on r.id = g.request_id
  left join public.av_positions ap on ap.id = r.position_id
  where g.id = any(p_gigs) and auth.uid() is not null and (g.status = 'open' or public.is_member(g.labor_org));
$$;
revoke all on function public.gig_requirements(uuid[]) from public, anon;
grant execute on function public.gig_requirements(uuid[]) to authenticated;

-- Link a posted job to a master directory position (company admins of the job's company).
create or replace function public.set_job_position(p_job uuid, p_position uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select org_id into v_org from public.jobs where id = p_job;
  if v_org is null or not public.is_org_admin(v_org) then raise exception 'Only a company admin can change this position'; end if;
  if p_position is not null and not exists (select 1 from public.av_positions where id = p_position and active) then raise exception 'Choose an active position from the directory'; end if;
  update public.jobs set position_id = p_position where id = p_job;
end $$;
revoke all on function public.set_job_position(uuid, uuid) from public, anon;
grant execute on function public.set_job_position(uuid, uuid) to authenticated;
