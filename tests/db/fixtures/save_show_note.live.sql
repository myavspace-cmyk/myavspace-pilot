-- public.save_show_note exactly as live on the pilot (read-only pg_get_functiondef, 2026-12-13). Test fixture only.
CREATE OR REPLACE FUNCTION public.save_show_note(p_event uuid, p_well text, p_improve text, p_remember text, p_shared boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare v_role text := public.event_role(p_event); org uuid; e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or v_role is null or (v_role = 'freelancer' and not exists (select 1 from public.offers o where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed')) then raise exception 'You did not work this show'; end if;
  if e.end_date >= public.pilot_today() then raise exception 'Notes open after the show ends'; end if;
  org := case v_role when 'planner' then e.planner_org when 'production' then e.production_org
    when 'labor' then coalesce(
      (select r.labor_org from public.staffing_requests r where r.event_id = p_event and r.labor_org is not null and r.status <> 'draft' and public.is_member(r.labor_org) limit 1),
      e.labor_org)
    else (select r.labor_org from public.offers o join public.staffing_requests r on r.id = o.request_id
          where o.event_id = p_event and o.freelancer_id = auth.uid() and o.status = 'confirmed' limit 1) end;
  insert into public.show_notes (event_id, author, went_well, improve, remember, shared, share_org, updated_at)
  values (p_event, auth.uid(), nullif(left(trim(p_well), 2000), ''), nullif(left(trim(p_improve), 2000), ''), nullif(left(trim(p_remember), 2000), ''), coalesce(p_shared, false), org, now())
  on conflict (event_id, author) do update set went_well = excluded.went_well, improve = excluded.improve, remember = excluded.remember,
    shared = excluded.shared, share_org = excluded.share_org, updated_at = now();
end $function$;
revoke all on function public.save_show_note(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.save_show_note(uuid, text, text, text, boolean) to authenticated;
