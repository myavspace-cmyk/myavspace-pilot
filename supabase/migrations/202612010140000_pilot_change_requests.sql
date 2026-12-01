-- Phase 6: change requests after quote approval. The approved quote never changes;
-- approved changes add to it (original + approved changes = revised total).
create table if not exists public.change_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  details text,
  status text not null default 'requested' check (status in ('requested','proposed','approved','declined','revisions')),
  requested_by uuid references auth.users,
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by uuid references auth.users, decision_note text
);
alter table public.change_requests enable row level security;
create policy change_requests_select on public.change_requests for select to authenticated using (public.event_role(event_id) in ('planner','production'));

create table if not exists public.change_revisions (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null references public.change_requests on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  rev_no int not null,
  lines jsonb not null default '[]',
  subtotal numeric(12,2) not null default 0,
  tax_rate numeric(6,3) not null default 0,
  total numeric(12,2) not null default 0,
  crew_need text, impact text,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  unique (change_id, rev_no)
);
alter table public.change_revisions enable row level security;
create policy change_revisions_select on public.change_revisions for select to authenticated using (public.event_role(event_id) in ('planner','production'));

-- Production-only note on a revision. The planner never sees it.
create table if not exists public.change_notes (
  revision_id uuid primary key references public.change_revisions on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  note text not null
);
alter table public.change_notes enable row level security;
create policy change_notes_select on public.change_notes for select to authenticated using (public.event_role(event_id) = 'production');

alter table public.staffing_requests add column if not exists change_id uuid references public.change_requests on delete set null;

create or replace function public.request_change(p_event uuid, p_title text, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if public.event_role(p_event) is distinct from 'planner' then raise exception 'Only the event planner can request a change'; end if;
  if not exists (select 1 from public.quotes q where q.event_id = p_event and q.status = 'approved') then raise exception 'Change requests open after the quote is approved'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Say what you want to change'; end if;
  insert into public.change_requests (event_id, title, details, requested_by) values (p_event, trim(p_title), nullif(trim(p_details), ''), auth.uid()) returning id into cid;
  perform public.log_activity(p_event, 'change_requested', trim(p_title));
  return cid;
end $$;

-- Production prepares a numbered revision. p_lines: [{"label":text,"qty":number,"rate":number}, ...]
create or replace function public.propose_change(p_change uuid, p_lines jsonb, p_tax numeric, p_crew_need text, p_impact text, p_note text)
returns int language plpgsql security definer set search_path = '' as $$
declare c public.change_requests; n int; sub numeric := 0; l jsonb; clean jsonb := '[]'; rid uuid;
begin
  select * into c from public.change_requests where id = p_change for update;
  if c.id is null or public.event_role(c.event_id) is distinct from 'production' then raise exception 'Only the production company can prepare a change'; end if;
  if c.status in ('approved','declined') then raise exception 'This change is already decided'; end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    if coalesce(trim(l->>'label'), '') <> '' then
      if coalesce((l->>'qty')::numeric, 0) <= 0 or (l->>'rate')::numeric is null then raise exception 'Each line needs a quantity and a price'; end if;
      clean := clean || jsonb_build_array(jsonb_build_object('label', trim(l->>'label'), 'qty', (l->>'qty')::numeric, 'rate', (l->>'rate')::numeric));
      sub := sub + (l->>'qty')::numeric * (l->>'rate')::numeric;
    end if;
  end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'Add at least one price line'; end if;
  if coalesce(p_tax, 0) < 0 or coalesce(p_tax, 0) > 25 then raise exception 'Tax rate must be between 0 and 25 percent'; end if;
  select coalesce(max(rev_no), 0) + 1 into n from public.change_revisions where change_id = p_change;
  insert into public.change_revisions (change_id, event_id, rev_no, lines, subtotal, tax_rate, total, crew_need, impact, created_by)
  values (p_change, c.event_id, n, clean, round(sub, 2), coalesce(p_tax, 0), round(sub * (1 + coalesce(p_tax, 0) / 100), 2),
    nullif(trim(p_crew_need), ''), nullif(trim(p_impact), ''), auth.uid()) returning id into rid;
  if coalesce(trim(p_note), '') <> '' then insert into public.change_notes (revision_id, event_id, note) values (rid, c.event_id, trim(p_note)); end if;
  update public.change_requests set status = 'proposed' where id = p_change;
  perform public.log_activity(c.event_id, 'change_proposed', c.title || ' (rev ' || n || ')');
  return n;
end $$;

-- The planner answers one exact revision. A stale revision is refused.
create or replace function public.respond_change(p_change uuid, p_rev int, p_action text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.change_requests; latest int;
begin
  select * into c from public.change_requests where id = p_change for update;
  if c.id is null or public.event_role(c.event_id) is distinct from 'planner' then raise exception 'Only the event planner can answer a change'; end if;
  if p_action is null or p_action not in ('approve','decline','revise') then raise exception 'Unknown answer'; end if;
  if c.status <> 'proposed' then raise exception 'There is no revision waiting for your answer'; end if;
  select max(rev_no) into latest from public.change_revisions where change_id = p_change;
  if p_rev is distinct from latest then raise exception 'This revision was replaced by revision %. Review the latest one.', latest; end if;
  if p_action = 'revise' and coalesce(trim(p_note), '') = '' then raise exception 'Say what should be revised'; end if;
  update public.change_requests set status = case p_action when 'approve' then 'approved' when 'decline' then 'declined' when 'revise' then 'revisions' end,
    decided_at = case when p_action in ('approve','decline') then now() end, decided_by = auth.uid(), decision_note = nullif(trim(p_note), '')
  where id = p_change;
  perform public.log_activity(c.event_id, 'change_' || case p_action when 'approve' then 'approved' when 'decline' then 'declined' else 'revisions_asked' end, c.title || ' (rev ' || latest || ')');
end $$;

-- Approved change adds a position to staff through Labor.
create or replace function public.add_change_position(p_change uuid, p_position text, p_date date, p_call time, p_hours numeric, p_headcount int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.change_requests; rid uuid; e public.events;
begin
  select * into c from public.change_requests where id = p_change;
  if c.id is null or public.event_role(c.event_id) is distinct from 'production' then raise exception 'Only the production company can add positions'; end if;
  if c.status <> 'approved' then raise exception 'The planner has not approved this change'; end if;
  select * into e from public.events where id = c.event_id;
  if p_date < e.start_date or p_date > e.end_date then raise exception 'Pick a date within the show'; end if;
  if coalesce(trim(p_position), '') = '' or p_call is null then raise exception 'Enter the position and call time'; end if;
  insert into public.staffing_requests (event_id, position, work_date, call_time, hours, headcount, change_id)
  values (c.event_id, trim(p_position), p_date, p_call, coalesce(p_hours, 10), greatest(coalesce(p_headcount, 1), 1), p_change) returning id into rid;
  perform public.log_activity(c.event_id, 'change_position_added', trim(p_position));
  return rid;
end $$;

revoke execute on function public.request_change(uuid, text, text), public.propose_change(uuid, jsonb, numeric, text, text, text),
  public.respond_change(uuid, int, text, text), public.add_change_position(uuid, text, date, time, numeric, int) from public, anon;
grant execute on function public.request_change(uuid, text, text), public.propose_change(uuid, jsonb, numeric, text, text, text),
  public.respond_change(uuid, int, text, text), public.add_change_position(uuid, text, date, time, numeric, int) to authenticated;
