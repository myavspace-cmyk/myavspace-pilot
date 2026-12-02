-- Idempotent import of master positions (used for the initial master list and the admin page's Import).
-- Rows: [{department, acronym, title, responsibility, aliases?: [..], qualification_note?: text}]
-- Stable key = department slug / acronym slug / title slug, so repeat imports update instead of duplicating.
create or replace function public.av_slug(p text) returns text language sql immutable set search_path = '' as $$
  select trim(both '-' from regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g'));
$$;

create or replace function public.av_flag_duplicates() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.av_positions p set review_flag = true, review_note = f.note || '.' from (
    select p.id, concat_ws('. ',
      (select 'Same title as ' || string_agg(o.acronym || ' (' || od.name || ')', '; ' order by od.display_order) from public.av_positions o join public.av_departments od on od.id = o.department_id where lower(o.title) = lower(p.title) and o.id <> p.id),
      (select 'Acronym ' || p.acronym || ' also used by ' || string_agg(o.title || ' (' || od.name || ')', '; ' order by od.display_order) from public.av_positions o join public.av_departments od on od.id = o.department_id where lower(o.acronym) = lower(p.acronym) and o.id <> p.id)) as note
    from public.av_positions p) f
  where f.id = p.id and f.note <> '' and not p.review_resolved and p.review_note is distinct from f.note || '.'
    and (p.review_note is null or p.review_note like 'Same title%' or p.review_note like 'Acronym%');
  select count(*) into n from public.av_positions where review_flag and not review_resolved;
  return n;
end $$;

create or replace function public.admin_import_positions(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_dept uuid; v_key text; v_ins int := 0; v_upd int := 0; v_new_depts int := 0; v_order int; v_existed boolean;
  v_seen jsonb := '{}'::jsonb; v_dk text;
begin
  if not public.is_pilot_admin() then raise exception 'Only MyAVSpace admins can import positions'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Nothing to import'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(trim(r->>'department'), '') = '' or coalesce(trim(r->>'acronym'), '') = '' or coalesce(trim(r->>'title'), '') = '' or coalesce(trim(r->>'responsibility'), '') = '' then
      raise exception 'Every row needs a department, acronym, title and responsibility (problem near "%")', coalesce(r->>'title', r->>'acronym', '?'); end if;
    v_dk := public.av_slug(r->>'department');
    select id into v_dept from public.av_departments where key = v_dk;
    if v_dept is null then
      insert into public.av_departments (key, name, display_order) values (v_dk, trim(r->>'department'), (select coalesce(max(display_order), 0) + 1 from public.av_departments)) returning id into v_dept;
      v_new_depts := v_new_depts + 1;
    end if;
    v_seen := jsonb_set(v_seen, array[v_dk], to_jsonb(coalesce((v_seen->>v_dk)::int, 0) + 1));
    v_key := v_dk || '/' || public.av_slug(r->>'acronym') || '/' || public.av_slug(r->>'title');
    v_existed := exists (select 1 from public.av_positions where import_key = v_key);
    v_order := coalesce((r->>'display_order')::int, (v_seen->>v_dk)::int);
    insert into public.av_positions (department_id, import_key, title, acronym, overview, aliases, qualification_required, qualification_note, display_order)
    values (v_dept, v_key, trim(r->>'title'), trim(r->>'acronym'), trim(r->>'responsibility'),
      coalesce(array(select trim(x) from jsonb_array_elements_text(coalesce(r->'aliases', '[]'::jsonb)) x where trim(x) <> ''), '{}'),
      coalesce(trim(r->>'qualification_note'), '') <> '', nullif(trim(r->>'qualification_note'), ''), v_order)
    on conflict (import_key) do update set title = excluded.title, acronym = excluded.acronym, overview = excluded.overview,
      aliases = array(select distinct x from unnest(public.av_positions.aliases || excluded.aliases) x),
      qualification_required = public.av_positions.qualification_required or excluded.qualification_required,
      qualification_note = coalesce(excluded.qualification_note, public.av_positions.qualification_note);
    if v_existed then v_upd := v_upd + 1; else v_ins := v_ins + 1; end if;
  end loop;
  perform public.av_flag_duplicates();
  return jsonb_build_object('rows', jsonb_array_length(p_rows), 'inserted', v_ins, 'updated', v_upd, 'new_departments', v_new_depts,
    'departments', (select count(*) from public.av_departments), 'positions', (select count(*) from public.av_positions));
end $$;
revoke execute on function public.av_flag_duplicates() from public, anon, authenticated;
