-- Stage 4: gear drafting fixes and planner readiness. EXECUTABLE DRAFT (throwaway local full schema only). Depends on
-- stage 3 (none of its objects, but applied in order). Apply as ONE transaction.
-- Preflight (read-only, built in): approved quotes must not have been edited outside the app (B1 would then block later edits).

-- Availability rule shared by the warehouse view and the planner readiness check (one rule, not two copies).
CREATE OR REPLACE FUNCTION public.gear_availability_rows(p_event uuid)
 RETURNS TABLE(item_id uuid, item_name text, needed integer, owned integer, elsewhere integer, available integer, short integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare e public.events; w record;
begin
  select * into e from public.events where id = p_event;
  if e.id is null then return; end if;   -- internal: callers check access
  select * into w from public.gear_window(p_event);
  return query
    with need as (select l.item_id, sum(l.qty)::int n from public.gear_lines l where l.event_id = p_event group by 1),
    other as (
      select l.item_id, sum(l.qty)::int n from public.gear_lines l join public.events x on x.id = l.event_id
      cross join lateral public.gear_window(x.id) ow
      where x.production_org = e.production_org and x.id <> p_event and l.status <> 'returned'
        and ow.w_start <= w.w_end and ow.w_end >= w.w_start and l.item_id in (select item_id from need)
      group by 1),
    rented as (
      select rl.item_id, sum(rl.qty)::int n from public.rental_request_lines rl join public.rental_requests rr on rr.id = rl.request_id
      where rr.event_id = p_event and rr.renter_org = e.production_org and rl.item_id is not null
        and exists (select 1 from public.rental_offers ro where ro.request_id = rr.id and ro.status in ('accepted','delivered','returned'))
      group by 1)
    select it.id, it.name, need.n, it.quantity, coalesce(other.n, 0),
      greatest(it.quantity - coalesce(other.n, 0), 0) + coalesce(rented.n, 0),
      greatest(need.n - greatest(it.quantity - coalesce(other.n, 0), 0) - coalesce(rented.n, 0), 0)
    from need join public.inventory_items it on it.id = need.item_id
      left join other on other.item_id = need.item_id left join rented on rented.item_id = need.item_id
    order by it.name;
end $function$;
revoke execute on function public.gear_availability_rows(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.gear_availability(p_event uuid)
 RETURNS TABLE(item_id uuid, item_name text, needed integer, owned integer, elsewhere integer, available integer, short integer)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or not public.sees_gear(e.production_org) then raise exception 'Not found'; end if;
  return query select * from public.gear_availability_rows(p_event);
end $function$;

create or replace function public.gear_short_exists(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.gear_availability_rows(p_event) g where g.short > 0) $$;
revoke execute on function public.gear_short_exists(uuid) from public, anon, authenticated;

-- Planner readiness: counts only; null for anyone but the show's planner or production company.
create or replace function public.event_readiness(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare n_sec int; n_ready int; n_lines int; n_loaded int;
begin
  if coalesce(public.event_role(p_event), '') not in ('planner', 'production') then return null; end if;
  select count(*), count(*) filter (where s.flag is null and exists (select 1 from public.gear_lines l where l.section_id = s.id))
    into n_sec, n_ready from public.gear_sections s where s.event_id = p_event;
  select count(*), count(*) filter (where l.status in ('loaded', 'returned')) into n_lines, n_loaded from public.gear_lines l where l.event_id = p_event;
  return jsonb_build_object('sections', n_sec, 'ready_sections', n_ready, 'gear',
    case when n_sec = 0 then 'none'
         when n_ready < n_sec or public.gear_short_exists(p_event) then 'preparing'
         when n_lines > 0 and n_loaded = n_lines then 'loaded'
         else 'ready' end);
end $$;
revoke execute on function public.event_readiness(uuid) from public, anon;
grant execute on function public.event_readiness(uuid) to authenticated;


-- Defect A fix (quotes and changes).
CREATE OR REPLACE FUNCTION public.draft_gear_sections(p_event uuid, p_source text, p_ref uuid, p_lines jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.events; ln jsonb; i int := 0; n int := 0; pos int; sid uuid; v_label text; v_kit uuid; v_sugg uuid;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' then return 0; end if;
  insert into public.event_gear (event_id) values (p_event) on conflict do nothing;
  select coalesce(max(position), 0) into pos from public.gear_sections where event_id = p_event;
  for ln in select value from jsonb_array_elements(p_lines) loop
    i := i + 1;
    v_label := left(nullif(trim(ln->>'label'), ''), 200);
    continue when v_label is null;
    -- Defect A: a negative price is a credit, discount or removal: no gear section. Line numbers stay document positions.
    continue when coalesce(case when (ln->>'rate') ~ '^-?[0-9]+(\.[0-9]+)?$' then (ln->>'rate')::numeric end, 0) < 0;
    continue when exists (select 1 from public.gear_sections s where s.event_id = p_event and s.source = p_source
      and coalesce(s.quote_id, s.change_id) = p_ref and s.line_no = i);
    select m.kit_id into v_kit from public.kit_matches m where m.org_id = e.production_org and m.label_norm = public.gear_norm(v_label);
    v_sugg := null;
    if v_kit is null then
      select k.id into v_sugg from public.kits k where k.org_id = e.production_org and public.gear_norm(k.name) = public.gear_norm(v_label);
    end if;
    pos := pos + 1;
    insert into public.gear_sections (event_id, source, quote_id, change_id, line_no, label, quote_qty, position, kit_id, suggested_kit, flag)
    values (p_event, p_source, case when p_source = 'quote' then p_ref end, case when p_source = 'change' then p_ref end, i, v_label,
      case when (ln->>'qty') ~ '^-?[0-9]+(\.[0-9]+)?$' then (ln->>'qty')::numeric end, pos, v_kit, v_sugg,
      case when p_source = 'change' then 'change' when v_kit is not null then 'kit_filled' end)
    returning id into sid;
    if v_kit is not null then
      insert into public.gear_lines (section_id, event_id, item_id, qty)
      select sid, p_event, ki.item_id, ki.qty from public.kit_items ki join public.inventory_items it on it.id = ki.item_id
      where ki.kit_id = v_kit and it.active;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

do $$ begin
  if exists (select 1 from public.quotes q join public.quote_revisions r on r.quote_id = q.id and r.rev = q.approved_rev
             where q.status = 'approved' and (r.amount is distinct from q.amount)) then
    raise exception 'Preflight: an approved quote differs from its approved revision; review before making approved quotes immutable'; end if;
end $$;
-- Defect B (B1): approved quotes are immutable in the database, as the app already enforces.
create or replace function public.trg_quote_approved_immutable() returns trigger
language plpgsql set search_path = '' as $function$
begin
  if old.status = 'approved' and (new.status is distinct from old.status or new.lines is distinct from old.lines
     or new.amount is distinct from old.amount or new.rev is distinct from old.rev) then
    raise exception 'An approved quote can''t be changed. Use a change request.';
  end if;
  return new;
end $function$;
create trigger quote_approved_immutable before update on public.quotes for each row execute function public.trg_quote_approved_immutable();


-- ROLLBACK (one transaction): restore draft_gear_sections and gear_availability from their migrations; drop trigger
-- quote_approved_immutable; drop functions trg_quote_approved_immutable, event_readiness, gear_short_exists,
-- gear_availability_rows.
