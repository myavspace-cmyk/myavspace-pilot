-- Quote requests from an account in more than one planning company (follow-up to workspace switching, #34).
-- NOT applied to the pilot. create_brief() picks "a" planner membership itself (limit 1, no order), so with two
-- planning companies the brief could be filed under the wrong one. This adds create_brief_for(p_planner, ...) that
-- takes the company explicitly, and makes the old signature refuse (instead of guessing) when the caller belongs to
-- more than one planning company. Single-company behavior of the old signature is unchanged.
-- Apply BEFORE turning on the "workspaces" flag (the app calls create_brief_for only when workspaces are active).

create or replace function public.create_brief_for(p_planner uuid, p_title text, p_venue text, p_city text, p_start date, p_end date,
  p_headcount int, p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare bid uuid; o uuid; n int := 0;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  if p_planner is null or not exists (select 1 from public.memberships m join public.orgs g on g.id = m.org_id
      where m.org_id = p_planner and m.user_id = (select auth.uid()) and g.kind = 'planner')
    then raise exception 'Only event planners can request quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Name your event'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the event dates'; end if;
  if p_start < public.pilot_today() then raise exception 'The event can''t start in the past'; end if;
  if coalesce(array_length(p_orgs, 1), 0) = 0 then raise exception 'Pick at least one company to ask'; end if;
  insert into public.briefs (planner_org, title, venue, city, start_date, end_date, headcount, needs, deadline, created_by)
  values (p_planner, left(trim(p_title), 120), nullif(trim(p_venue), ''), nullif(trim(p_city), ''), p_start, p_end, p_headcount,
    coalesce(p_needs, '{}'), p_deadline, (select auth.uid())) returning id into bid;
  foreach o in array p_orgs loop
    if exists (select 1 from public.orgs where id = o and kind = 'production' and listed) then
      insert into public.quote_requests (brief_id, production_org, note) values (bid, o, nullif(left(trim(p_note), 1000), '')) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'None of those companies take quote requests'; end if;
  return bid;
end $$;

-- Old signature: same result for one planning company; refuses to guess with several.
create or replace function public.create_brief(p_title text, p_venue text, p_city text, p_start date, p_end date, p_headcount int,
  p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare porg uuid[];
begin
  select array_agg(m.org_id) into porg from public.memberships m join public.orgs g on g.id = m.org_id where m.user_id = auth.uid() and g.kind = 'planner';
  if coalesce(array_length(porg, 1), 0) = 0 then raise exception 'Only event planners can request quotes'; end if;
  if array_length(porg, 1) > 1 then raise exception 'Choose which planning company is asking (switch to it first)'; end if;
  return public.create_brief_for(porg[1], p_title, p_venue, p_city, p_start, p_end, p_headcount, p_needs, p_deadline, p_orgs, p_note);
end $$;

revoke execute on function public.create_brief_for(uuid, text, text, text, date, date, int, text[], date, uuid[], text) from public, anon;
grant execute on function public.create_brief_for(uuid, text, text, text, date, date, int, text[], date, uuid[], text) to authenticated;
revoke execute on function public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text) from public, anon;
grant execute on function public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text) to authenticated;
