-- Phase 4b: wrap check-in.
-- * wrap_gear: the warehouse manager (or a company admin) checks a show's gear back in, many lines at once.
--   Each line comes back 'returned' or 'damaged' (damaged needs a note). Lines left out stay as they are.
-- * To-dos: gear still out after a show ends (warehouse), rentals due back (renter), rentals to collect (rental company).

create or replace function public.wrap_gear(p_event uuid, p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare ln jsonb; v_id uuid; v_status text; v_note text; n int := 0;
begin
  perform public.gear_event_org(p_event);  -- warehouse manager or company admin of the show's production company
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Nothing to check in'; end if;
  if jsonb_array_length(p_lines) > 1000 then raise exception 'Too many lines at once'; end if;
  for ln in select value from jsonb_array_elements(p_lines) loop
    v_id := case when coalesce(ln->>'line', '') ~ '^[0-9a-fA-F-]{36}$' then (ln->>'line')::uuid end;
    v_status := ln->>'status';
    v_note := nullif(left(trim(coalesce(ln->>'note', '')), 500), '');
    continue when v_id is null or v_status is null;
    if v_status not in ('returned', 'damaged') then raise exception 'Gear can only come back returned or damaged'; end if;
    if not exists (select 1 from public.gear_lines where id = v_id and event_id = p_event) then raise exception 'That gear isn''t on this show'; end if;
    if v_status = 'damaged' and v_note is null then
      raise exception 'Say what was damaged on %', (select it.name from public.gear_lines l join public.inventory_items it on it.id = l.item_id where l.id = v_id);
    end if;
    update public.gear_lines set status = v_status, note = coalesce(v_note, note), updated_by = auth.uid(), updated_at = now()
      where id = v_id and (status is distinct from v_status or v_note is not null);
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.wrap_gear(uuid, jsonb) from public, anon;
grant execute on function public.wrap_gear(uuid, jsonb) to authenticated;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('gear_wrap' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''gear_wrap'', ''Check gear back in: '' || e.name, e.name, ''/events/'' || e.id || ''/wrap'', coalesce(e.end_date, e.start_date)
    from public.events e, me
    where coalesce(e.end_date, e.start_date) < me.today and coalesce(e.end_date, e.start_date) >= me.today - 30 and public.is_warehouse(e.production_org)
      and exists (select 1 from public.gear_lines l where l.event_id = e.id and l.status in (''pulled'',''packed'',''loaded''))
  union all
  select ''rental_return'', ''Rental due back: '' || r.title, r.title, ''/events/'' || r.event_id || ''/wrap'', r.end_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = ''delivered'' and r.end_date <= me.today and public.is_warehouse(r.renter_org)
  union all
  select ''rental_collect'', ''Collect rental: '' || r.title, r.title, ''/rentals?tab=received'', r.end_date
    from public.rental_offers o join public.rental_requests r on r.id = o.request_id, me
    where o.status = ''delivered'' and r.end_date < me.today and public.is_warehouse(o.vendor_org)
\1order by 5 nulls last');
    if position('gear_wrap' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;
