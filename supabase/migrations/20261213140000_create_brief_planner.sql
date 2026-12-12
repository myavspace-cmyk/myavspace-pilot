-- Quote requests from an account in more than one planning company (follow-up to workspace switching, #34).
-- NOT applied to the pilot. Depends on 20261213100000_workspaces_flag.sql (feature_on).
--
-- Compatibility contract:
--   * "workspaces" flag OFF: create_brief behaves EXACTLY as today (same planner selection, same checks and messages);
--     create_brief_for is refused.
--   * flag ON: create_brief_for(p_planner, ...) names the planning company explicitly (the app passes the active
--     workspace); create_brief still works for accounts in ONE planning company and refuses, instead of guessing,
--     for accounts in several.
-- Each call is one transaction: a refusal at any point (for example no listed company) leaves no brief behind.

-- Internal (no client grant): the original body, with the planning company passed in. The membership check is here so
-- no caller can file a brief under a company the user isn't in.
create or replace function public.create_brief_internal(p_planner uuid, p_title text, p_venue text, p_city text, p_start date, p_end date,
  p_headcount int, p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare bid uuid; o uuid; n int := 0;
begin
  if p_planner is null or not exists (select 1 from public.memberships m join public.orgs g on g.id = m.org_id
      where m.org_id = p_planner and m.user_id = auth.uid() and g.kind = 'planner')
    then raise exception 'Only event planners can request quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Name your event'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the event dates'; end if;
  if p_start < public.pilot_today() then raise exception 'The event can''t start in the past'; end if;
  if coalesce(array_length(p_orgs, 1), 0) = 0 then raise exception 'Pick at least one company to ask'; end if;
  insert into public.briefs (planner_org, title, venue, city, start_date, end_date, headcount, needs, deadline, created_by)
  values (p_planner, left(trim(p_title), 120), nullif(trim(p_venue), ''), nullif(trim(p_city), ''), p_start, p_end, p_headcount,
    coalesce(p_needs, '{}'), p_deadline, auth.uid()) returning id into bid;
  foreach o in array p_orgs loop
    if exists (select 1 from public.orgs where id = o and kind = 'production' and listed) then
      insert into public.quote_requests (brief_id, production_org, note) values (bid, o, nullif(left(trim(p_note), 1000), '')) on conflict do nothing;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'None of those companies take quote requests'; end if;
  return bid;
end $$;

-- Explicit company: only with workspaces on.
create or replace function public.create_brief_for(p_planner uuid, p_title text, p_venue text, p_city text, p_start date, p_end date,
  p_headcount int, p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.feature_on('workspaces') then raise exception 'Choosing the planning company needs workspaces turned on'; end if;
  return public.create_brief_internal(p_planner, p_title, p_venue, p_city, p_start, p_end, p_headcount, p_needs, p_deadline, p_orgs, p_note);
end $$;

-- Old signature. Flag off: the original planner selection, unchanged. Flag on: refuses to guess between companies.
create or replace function public.create_brief(p_title text, p_venue text, p_city text, p_start date, p_end date, p_headcount int,
  p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare porg uuid;
begin
  if public.feature_on('workspaces') and (select count(*) from public.memberships m join public.orgs g on g.id = m.org_id
      where m.user_id = auth.uid() and g.kind = 'planner') > 1
    then raise exception 'Choose which planning company is asking (switch to it first)'; end if;
  select m.org_id into porg from public.memberships m join public.orgs g on g.id = m.org_id where m.user_id = auth.uid() and g.kind = 'planner' limit 1;
  if porg is null then raise exception 'Only event planners can request quotes'; end if;
  return public.create_brief_internal(porg, p_title, p_venue, p_city, p_start, p_end, p_headcount, p_needs, p_deadline, p_orgs, p_note);
end $$;

revoke execute on function public.create_brief_internal(uuid, text, text, text, date, date, int, text[], date, uuid[], text) from public, anon, authenticated;
revoke execute on function public.create_brief_for(uuid, text, text, text, date, date, int, text[], date, uuid[], text) from public, anon;
grant execute on function public.create_brief_for(uuid, text, text, text, date, date, int, text[], date, uuid[], text) to authenticated;
revoke execute on function public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text) from public, anon;
grant execute on function public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text) to authenticated;
