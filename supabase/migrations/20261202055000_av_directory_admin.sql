-- Master AV Position Directory step 5: MyAVSpace-admin management. Nothing is ever permanently removed:
-- positions and departments are deactivated, and review flags are resolved with a note.

create or replace function public.admin_save_department(p_id uuid, p_name text, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_key text;
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage the directory'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the department a name'; end if;
  v_key := public.av_slug(p_name);
  if exists (select 1 from public.av_departments where key = v_key and id is distinct from p_id) then raise exception 'A department with that name already exists'; end if;
  if p_id is null then
    insert into public.av_departments (key, name, display_order, active)
    values (v_key, trim(p_name), (select coalesce(max(display_order), 0) + 1 from public.av_departments), coalesce(p_active, true)) returning id into v_id;
  else
    update public.av_departments set name = trim(p_name), active = coalesce(p_active, active) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Department not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_save_position(p_id uuid, p_department uuid, p_title text, p_acronym text, p_overview text,
  p_aliases text[], p_qual_note text, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_dk text; v_key text;
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage the directory'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_acronym), '') = '' or coalesce(trim(p_overview), '') = '' then
    raise exception 'Every position needs a title, acronym and responsibility overview'; end if;
  select key into v_dk from public.av_departments where id = p_department;
  if v_dk is null then raise exception 'Choose a department'; end if;
  if p_id is null then
    v_key := v_dk || '/' || public.av_slug(p_acronym) || '/' || public.av_slug(p_title);
    if exists (select 1 from public.av_positions where import_key = v_key) then raise exception 'That position already exists in this department'; end if;
    insert into public.av_positions (department_id, import_key, title, acronym, overview, aliases, qualification_required, qualification_note, active, display_order)
    values (p_department, v_key, trim(p_title), trim(p_acronym), trim(p_overview),
      coalesce(array(select distinct trim(x) from unnest(coalesce(p_aliases, '{}')) x where trim(x) <> ''), '{}'),
      coalesce(trim(p_qual_note), '') <> '', nullif(trim(p_qual_note), ''), coalesce(p_active, true),
      (select coalesce(max(display_order), 0) + 1 from public.av_positions where department_id = p_department))
    returning id into v_id;
  else
    -- The stable id and import key never change, so profiles, requests and re-imports keep pointing at the same record.
    update public.av_positions set department_id = p_department, title = trim(p_title), acronym = trim(p_acronym), overview = trim(p_overview),
      aliases = coalesce(array(select distinct trim(x) from unnest(coalesce(p_aliases, '{}')) x where trim(x) <> ''), '{}'),
      qualification_required = coalesce(trim(p_qual_note), '') <> '', qualification_note = nullif(trim(p_qual_note), ''),
      active = coalesce(p_active, active)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Position not found'; end if;
  end if;
  perform public.av_flag_duplicates();
  return v_id;
end $$;

create or replace function public.admin_set_position_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage the directory'; end if;
  update public.av_positions set active = p_active where id = p_id;
  if not found then raise exception 'Position not found'; end if;
end $$;

-- Move a position or department one place up (-1) or down (+1).
create or replace function public.admin_move(p_kind text, p_id uuid, p_dir integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cur int; v_other uuid; v_other_ord int; v_dept uuid;
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage the directory'; end if;
  if p_kind = 'department' then
    select display_order into v_cur from public.av_departments where id = p_id;
    select id, display_order into v_other, v_other_ord from public.av_departments
      where case when p_dir < 0 then display_order < v_cur else display_order > v_cur end
      order by case when p_dir < 0 then -display_order else display_order end limit 1;
    if v_other is null then return; end if;
    update public.av_departments set display_order = v_other_ord where id = p_id;
    update public.av_departments set display_order = v_cur where id = v_other;
  elsif p_kind = 'position' then
    select display_order, department_id into v_cur, v_dept from public.av_positions where id = p_id;
    select id, display_order into v_other, v_other_ord from public.av_positions
      where department_id = v_dept and case when p_dir < 0 then display_order < v_cur else display_order > v_cur end
      order by case when p_dir < 0 then -display_order else display_order end limit 1;
    if v_other is null then return; end if;
    update public.av_positions set display_order = v_other_ord where id = p_id;
    update public.av_positions set display_order = v_cur where id = v_other;
  else raise exception 'Unknown item'; end if;
end $$;

create or replace function public.admin_resolve_review(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can manage the directory'; end if;
  update public.av_positions set review_resolved = true,
    review_note = trim(both ' ' from coalesce(review_note, '') || case when coalesce(trim(p_note), '') = '' then '' else ' Resolved: ' || trim(p_note) end)
  where id = p_id and review_flag;
  if not found then raise exception 'That position is not flagged for review'; end if;
end $$;

revoke all on function public.admin_save_department(uuid, text, boolean), public.admin_save_position(uuid, uuid, text, text, text, text[], text, boolean),
  public.admin_set_position_active(uuid, boolean), public.admin_move(text, uuid, integer), public.admin_resolve_review(uuid, text) from public, anon;
grant execute on function public.admin_save_department(uuid, text, boolean), public.admin_save_position(uuid, uuid, text, text, text, text[], text, boolean),
  public.admin_set_position_active(uuid, boolean), public.admin_move(text, uuid, integer), public.admin_resolve_review(uuid, text) to authenticated;
