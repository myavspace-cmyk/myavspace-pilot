-- Rollback: restore the original create_brief (verbatim from 20261201034941_pilot_find_av.sql) and drop create_brief_for.
-- Turn the "workspaces" flag off first (the app then uses create_brief only).
begin;
create or replace function public.create_brief(p_title text, p_venue text, p_city text, p_start date, p_end date, p_headcount int,
  p_needs text[], p_deadline date, p_orgs uuid[], p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare porg uuid; bid uuid; o uuid; n int := 0;
begin
  select m.org_id into porg from public.memberships m join public.orgs g on g.id = m.org_id where m.user_id = auth.uid() and g.kind = 'planner' limit 1;
  if porg is null then raise exception 'Only event planners can request quotes'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Name your event'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the event dates'; end if;
  if p_start < public.pilot_today() then raise exception 'The event can''t start in the past'; end if;
  if coalesce(array_length(p_orgs, 1), 0) = 0 then raise exception 'Pick at least one company to ask'; end if;
  insert into public.briefs (planner_org, title, venue, city, start_date, end_date, headcount, needs, deadline, created_by)
  values (porg, left(trim(p_title), 120), nullif(trim(p_venue), ''), nullif(trim(p_city), ''), p_start, p_end, p_headcount,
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
drop function if exists public.create_brief_for(uuid, text, text, text, date, date, int, text[], date, uuid[], text);
drop function if exists public.create_brief_internal(uuid, text, text, text, date, date, int, text[], date, uuid[], text);
commit;
