-- Crew compensation privacy. EXECUTABLE DRAFT, NOT PART OF OWNER DECISION 1 AND NOT APPROVED.
-- Found in the 2026-12-14 full-schema disclosure scan for #62. Crew default pay rates and private roster notes are
-- company-internal compensation records, not client financial records, so this needs its own owner decision.
--
-- Today:
--   * labor_roster.default_rate / rate_unit have a column SELECT grant, and roster_select lets every member of the
--     company read every roster row: any member (in-house techs included) reads colleagues' pay rates directly.
--   * labor_crew() (SECURITY DEFINER) returns default_rate, rate_unit AND the private notes to every company member.
--   * The UI only renders the roster for labor companies, but the RPC and the table are reachable from any member session.
-- Pilot (read-only, 2026-12-14): 3 companies have roster rows, 2 rows carry a rate, 1 a private note, and none of
-- those companies has a non-admin member, so no colleague could have read them yet.
-- Not changed: profiles.day_rate / hourly_rate. Technicians publish those themselves on their public profile.
--
-- Proposed rule: a company's admins and labor-department coordinators (who book and pay crew) see rates and notes;
-- other members see the roster without them. The app reads rates only through labor_crew(), so no app change is needed.
begin;

create or replace function public.sees_crew_pay(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = auth.uid() and (m.role = 'admin' or m.department = 'labor'))
$$;
revoke execute on function public.sees_crew_pay(uuid) from public, anon;
grant execute on function public.sees_crew_pay(uuid) to authenticated;

-- Direct table reads: the rate columns are no longer readable. Other granted columns are unchanged.
revoke select (default_rate, rate_unit) on public.labor_roster from authenticated;

create or replace function public.labor_crew(p_labor_org uuid)
 returns table(user_id uuid, full_name text, email text, phone text, role_title text, city text, skills text[], bio text,
               default_rate numeric, rate_unit text, notes text, upcoming integer, confirmed_total integer)
 language plpgsql stable security definer set search_path to '' as $function$
declare v_pay boolean := public.sees_crew_pay(p_labor_org);
begin
  if not public.is_member(p_labor_org) then raise exception 'Not found'; end if;
  return query
    select p.id, p.full_name, p.email, p.phone, p.role_title, p.city, p.skills, p.bio,
      case when v_pay then r.default_rate end, case when v_pay then r.rate_unit end, case when v_pay then r.notes end,
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed' and s.work_date >= current_date),
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed')
    from public.labor_roster r join public.profiles p on p.id = r.user_id
    where r.labor_org = p_labor_org
    order by p.full_name;
end $function$;

commit;
-- No rollback that restores the reads. If something breaks, fix forward (e.g. widen sees_crew_pay) with owner approval.
