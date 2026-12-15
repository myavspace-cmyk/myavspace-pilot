-- DRAFT ONLY: NOT A MIGRATION. Gear-drafting fixes (migration 4 in the review package). Replaces two functions from
-- 20261205010000_phase2a_warehouse_gear.sql and adds one internal helper. Regression tests: tests/e2e/gear-drafting.e2e.mjs
-- (#49) and the local run recorded in db-migration-review.md. Nothing is deleted or re-filled automatically: changed
-- sections are flagged for the warehouse ("Mark reviewed" clears the flag, as today).
-- Defect A: credit/discount/removal lines (negative price) were drafted as gear sections (quotes and changes).
-- Defect B: if an approved quote were revised and approved again, sections already drafted would stay out of date, and a
--           line replaced at the same position would never be drafted. REACHABILITY (checked 2026-12-15): no RPC or app
--           code can change an approved quote (save_quote refuses; nothing moves a quote out of 'approved'), so B is only
--           reachable by a direct database edit. RECOMMENDED: B1, a guard that makes approved quotes immutable in the
--           database. B2 (reconcile_quote_sections) is kept as the design if the product ever allows revising approved quotes.

-- B1 (recommended). Approved quotes are immutable: scope changes go through change requests, as the app already says.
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

-- B2 (only if revising approved quotes is ever allowed; not needed with B1):

create or replace function public.reconcile_quote_sections(p_event uuid, p_quote uuid, p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $function$
-- Sections drafted from this quote whose line is gone, renamed or now a credit: detached (line_no -> null) and flagged, so
-- the line's new content can be drafted under its number. Gear already on them stays: the warehouse decides.
-- Quantity-only change: the section keeps its line, takes the new quantity, and is flagged.
declare n1 int; n2 int;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then return 0; end if;
  update public.gear_sections s set line_no = null, flag = 'change'
   where s.event_id = p_event and s.source = 'quote' and s.quote_id = p_quote and s.line_no is not null
     and (s.line_no > jsonb_array_length(p_lines)
          or public.gear_norm(p_lines -> (s.line_no - 1) ->> 'label') <> public.gear_norm(s.label)
          or coalesce(case when (p_lines -> (s.line_no - 1) ->> 'rate') ~ '^-?[0-9]+(\.[0-9]+)?$' then (p_lines -> (s.line_no - 1) ->> 'rate')::numeric end, 0) < 0);
  get diagnostics n1 = row_count;
  update public.gear_sections s set quote_qty = x.q, flag = 'change'
    from (select ord::int as no, case when (v ->> 'qty') ~ '^-?[0-9]+(\.[0-9]+)?$' then (v ->> 'qty')::numeric end as q
          from jsonb_array_elements(p_lines) with ordinality as t(v, ord)) x
   where s.event_id = p_event and s.source = 'quote' and s.quote_id = p_quote and s.line_no = x.no and s.quote_qty is distinct from x.q;
  get diagnostics n2 = row_count;
  return n1 + n2;
end $function$;
revoke execute on function public.reconcile_quote_sections(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function public.draft_gear_sections(p_event uuid, p_source text, p_ref uuid, p_lines jsonb) returns int
language plpgsql security definer set search_path = '' as $function$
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
    -- FIX A: a negative price is a credit, discount or removal. It needs no gear, so it gets no section. line_no stays the
    -- line's position in the document (i counts every line), so later lines keep their numbers.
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

create or replace function public.trg_quote_gear() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare n int; e public.events;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    -- FIX B: on (re-)approval, reconcile sections drafted from this quote (detach changed lines, update quantities, flag),
    -- then draft_gear_sections drafts every line number that has no section (new and replaced lines).
    perform public.reconcile_quote_sections(new.event_id, new.id, new.lines);
    n := public.draft_gear_sections(new.event_id, 'quote', new.id, new.lines);
    if n > 0 then
      select * into e from public.events where id = new.event_id;
      perform public.notify_warehouse(e.production_org, e.id, 'gear', 'Gear list drafted: ' || e.name || ' (' || n || ' section' || case when n = 1 then '' else 's' end || ')', '/events/' || e.id);
    end if;
  end if;
  return new;
end $function$;

-- ROLLBACK: drop trigger quote_approved_immutable on public.quotes; drop function public.trg_quote_approved_immutable();
-- re-run draft_gear_sections and trg_quote_gear exactly as in 20261205010000_phase2a_warehouse_gear.sql;
-- drop function public.reconcile_quote_sections(uuid, uuid, jsonb). Detached sections keep line_no null (harmless). Flags already set stay (the warehouse clears them).
-- Existing data (read-only pilot lookup 2026-12-15): 9 gear sections, 0 from changes, 0 negative change lines; 5 approved
-- quotes. No backfill: the fix applies from the next approval. A one-off report query (read-only) lists sections whose
-- quote line differs today, for the warehouse to review if wanted.
