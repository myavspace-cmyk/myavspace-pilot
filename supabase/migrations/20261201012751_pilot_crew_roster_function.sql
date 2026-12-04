
-- Private crew notes are readable only through labor_crew(), never by the freelancer.
revoke select on public.labor_roster from authenticated;
grant select (labor_org, user_id, default_rate, rate_unit, added_at) on public.labor_roster to authenticated;

create or replace function public.labor_crew(p_labor_org uuid)
returns table (user_id uuid, full_name text, email text, phone text, role_title text, city text, skills text[], bio text,
  default_rate numeric, rate_unit text, notes text, upcoming int, confirmed_total int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_labor_org) then raise exception 'Not found'; end if;
  return query
    select p.id, p.full_name, p.email, p.phone, p.role_title, p.city, p.skills, p.bio, r.default_rate, r.rate_unit, r.notes,
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed' and s.work_date >= current_date),
      (select count(*)::int from public.offers o join public.staffing_requests s on s.id = o.request_id
        where o.freelancer_id = p.id and s.labor_org = p_labor_org and o.status = 'confirmed')
    from public.labor_roster r join public.profiles p on p.id = r.user_id
    where r.labor_org = p_labor_org
    order by p.full_name;
end $$;
revoke execute on function public.labor_crew(uuid) from public, anon;
grant execute on function public.labor_crew(uuid) to authenticated;
