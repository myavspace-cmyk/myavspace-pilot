-- Classes can say which position they prepare for, so each skills-quiz study guide can list upcoming live classes.
alter table public.classes add column if not exists position_id uuid references public.av_positions(id) on delete set null;
create index if not exists classes_position on public.classes (position_id, class_date) where status = 'open';

drop function if exists public.save_class(uuid, text, text, text, date, time, text, text, text, numeric, integer, text, text);
create or replace function public.save_class(p_org uuid, p_title text, p_instructor text, p_provider text, p_date date, p_time time,
  p_duration text, p_format text, p_location text, p_price numeric, p_seats integer, p_level text, p_description text, p_position uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare cid uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can list a class'; end if;
  if coalesce(trim(p_title), '') = '' or p_date is null or p_time is null then raise exception 'Enter a title, date and start time'; end if;
  if p_date < public.pilot_today() then raise exception 'The class date is in the past'; end if;
  if p_position is not null and not exists (select 1 from public.av_positions where id = p_position and active) then raise exception 'Unknown position'; end if;
  insert into public.classes (org_id, title, instructor, provider, class_date, start_time, duration, format, location, price, seats, level, description, created_by, position_id)
  values (p_org, left(trim(p_title), 140), nullif(trim(p_instructor), ''), coalesce(nullif(trim(p_provider), ''), (select name from public.orgs where id = p_org)),
    p_date, p_time, nullif(trim(p_duration), ''), case when p_format = 'online' then 'online' else 'in_person' end, nullif(trim(p_location), ''),
    greatest(coalesce(p_price, 0), 0), greatest(coalesce(p_seats, 20), 1), nullif(trim(p_level), ''), nullif(left(trim(p_description), 1200), ''), auth.uid(), p_position)
  returning id into cid;
  return cid;
end $function$;
revoke all on function public.save_class(uuid, text, text, text, date, time, text, text, text, numeric, integer, text, text, uuid) from public, anon;
grant execute on function public.save_class(uuid, text, text, text, date, time, text, text, text, numeric, integer, text, text, uuid) to authenticated;
