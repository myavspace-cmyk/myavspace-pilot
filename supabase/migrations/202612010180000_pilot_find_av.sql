-- Phase 10: Find AV Services. Planners search listed production companies, send one brief to several,
-- compare their replies and select one, which creates the show with that quote approved.
alter table public.orgs
  add column if not exists listed boolean not null default false,
  add column if not exists services text[] not null default '{}',
  add column if not exists coverage text,
  add column if not exists blurb text;

create or replace function public.set_org_listing(p_org uuid, p_listed boolean, p_services text[], p_coverage text, p_blurb text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) or not exists (select 1 from public.orgs where id = p_org and kind = 'production') then
    raise exception 'Only a production company admin can edit the directory listing';
  end if;
  update public.orgs set listed = coalesce(p_listed, false),
    services = coalesce((select array_agg(distinct left(trim(s), 60)) from unnest(p_services) s where trim(s) <> ''), '{}'),
    coverage = nullif(left(trim(p_coverage), 200), ''), blurb = nullif(left(trim(p_blurb), 600), '')
  where id = p_org;
end $$;

-- Listed production companies for planners, best match first.
create or replace function public.av_directory(p_needs text[], p_city text, p_q text)
returns table (org_id uuid, name text, services text[], coverage text, blurb text, matched int, wanted int, covers_city boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare city text := lower(trim(split_part(coalesce(p_city, ''), ',', 1))); q text := lower(coalesce(trim(p_q), ''));
begin
  if not exists (select 1 from public.memberships m join public.orgs o on o.id = m.org_id where m.user_id = auth.uid() and o.kind = 'planner') then
    raise exception 'Find AV Services is for event planners';
  end if;
  return query
    select o.id, o.name, o.services, o.coverage, o.blurb,
      (select count(*)::int from unnest(coalesce(p_needs, '{}')) n where n = any(o.services)),
      coalesce(array_length(p_needs, 1), 0),
      city = '' or lower(coalesce(o.coverage, '')) like '%' || city || '%'
    from public.orgs o
    where o.kind = 'production' and o.listed and (q = '' or lower(o.name) like '%' || q || '%')
    order by 8 desc, 6 desc, o.name;
end $$;

create table if not exists public.briefs (
  id uuid primary key default gen_random_uuid(),
  planner_org uuid not null references public.orgs on delete cascade,
  title text not null,
  venue text, city text,
  start_date date not null, end_date date not null,
  headcount int,
  needs text[] not null default '{}',
  deadline date,
  status text not null default 'open' check (status in ('open','awarded','closed')),
  awarded_event uuid references public.events on delete set null,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
alter table public.briefs enable row level security;

create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  brief_id uuid not null references public.briefs on delete cascade,
  production_org uuid not null references public.orgs on delete cascade,
  note text,
  status text not null default 'requested' check (status in ('requested','quoted','declined','selected','not_selected','withdrawn')),
  quote_total numeric(12,2),
  quote_scope text,
  decline_reason text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (brief_id, production_org)
);
alter table public.quote_requests enable row level security;

create policy briefs_select on public.briefs for select to authenticated using (
  public.is_member(planner_org)
  or exists (select 1 from public.quote_requests r where r.brief_id = briefs.id and public.is_member(r.production_org))
);
-- Each company sees only its own request and reply, never the other bids.
create policy quote_requests_select on public.quote_requests for select to authenticated using (
  public.is_member(production_org) or exists (select 1 from public.briefs b where b.id = quote_requests.brief_id and public.is_member(b.planner_org))
);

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

create or replace function public.respond_quote_request(p_req uuid, p_total numeric, p_scope text, p_decline boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.quote_requests; b public.briefs;
begin
  select * into r from public.quote_requests where id = p_req for update;
  if r.id is null or not public.is_member(r.production_org) then raise exception 'Only the company asked can answer this request'; end if;
  select * into b from public.briefs where id = r.brief_id;
  if b.status <> 'open' or r.status not in ('requested','quoted') then raise exception 'This request is closed'; end if;
  if coalesce(p_decline, false) then
    update public.quote_requests set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), responded_at = now() where id = p_req;
  else
    if coalesce(p_total, 0) <= 0 then raise exception 'Enter your quote total'; end if;
    if coalesce(trim(p_scope), '') = '' then raise exception 'Describe what the quote covers'; end if;
    update public.quote_requests set status = 'quoted', quote_total = round(p_total, 2), quote_scope = left(trim(p_scope), 2000), responded_at = now() where id = p_req;
  end if;
end $$;

create or replace function public.withdraw_quote_request(p_req uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.quote_requests; b public.briefs;
begin
  select * into r from public.quote_requests where id = p_req for update;
  select * into b from public.briefs where id = r.brief_id;
  if r.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can withdraw this request'; end if;
  if b.status <> 'open' or r.status not in ('requested','quoted') then raise exception 'This request is closed'; end if;
  update public.quote_requests set status = 'withdrawn' where id = p_req;
end $$;

-- Selecting a reply creates the show with that quote already approved, and closes the other requests.
create or replace function public.select_quote_request(p_req uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.quote_requests; b public.briefs; eid uuid; qid uuid; ln jsonb;
begin
  select * into r from public.quote_requests where id = p_req for update;
  select * into b from public.briefs where id = r.brief_id for update;
  if r.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can select a quote'; end if;
  if b.status <> 'open' then raise exception 'You already chose a company for this event'; end if;
  if r.status <> 'quoted' then raise exception 'This company hasn''t sent a quote yet'; end if;
  insert into public.events (name, venue, city, start_date, end_date, planner_org, production_org, status)
  values (b.title, b.venue, b.city, b.start_date, b.end_date, b.planner_org, r.production_org, 'approved') returning id into eid;
  ln := jsonb_build_array(jsonb_build_object('label', left(r.quote_scope, 200), 'qty', 1, 'rate', r.quote_total));
  insert into public.quotes (event_id, title, amount, number, rev, lines, subtotal, tax_rate, notes, status, approved_by, approved_at, approved_rev)
  values (eid, 'Quote for ' || b.title, r.quote_total, 'Q-' || nextval('public.quote_no_seq'), 1, ln, r.quote_total, 0, r.quote_scope,
    'approved', auth.uid(), now(), 1) returning id into qid;
  insert into public.quote_revisions (quote_id, event_id, rev, lines, subtotal, tax_rate, amount, notes, created_by)
  values (qid, eid, 1, ln, r.quote_total, 0, r.quote_total, r.quote_scope, auth.uid());
  update public.quote_requests set status = 'selected' where id = p_req;
  update public.quote_requests set status = 'not_selected' where brief_id = b.id and id <> p_req and status in ('requested','quoted');
  update public.briefs set status = 'awarded', awarded_event = eid where id = b.id;
  perform public.log_activity(eid, 'quote_approved', 'Selected from Find AV Services');
  return eid;
end $$;

create or replace function public.close_brief(p_brief uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.briefs;
begin
  select * into b from public.briefs where id = p_brief for update;
  if b.id is null or not public.is_member(b.planner_org) then raise exception 'Only the planner can close this request'; end if;
  if b.status <> 'open' then raise exception 'This request is already closed'; end if;
  update public.briefs set status = 'closed' where id = p_brief;
  update public.quote_requests set status = 'withdrawn' where brief_id = p_brief and status in ('requested','quoted');
end $$;

create or replace function public.trg_quote_requests_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.briefs; co text;
begin
  select * into b from public.briefs where id = new.brief_id;
  select name into co from public.orgs where id = new.production_org;
  if tg_op = 'INSERT' then
    perform public.notify_org(new.production_org, null, 'qr_new', 'New quote request: ' || b.title, '/requests');
  elsif new.status is distinct from old.status or new.quote_total is distinct from old.quote_total then
    if new.status = 'quoted' then
      perform public.notify_org(b.planner_org, null, 'qr_quoted', co || ' sent a quote for ' || b.title, '/requests');
    elsif new.status = 'declined' then
      perform public.notify_org(b.planner_org, null, 'qr_declined', co || ' can''t quote ' || b.title, '/requests');
    elsif new.status = 'selected' then
      perform public.notify_org(new.production_org, b.awarded_event, 'qr_selected', 'You were selected for ' || b.title, '/requests');
    elsif new.status in ('not_selected','withdrawn') then
      perform public.notify_org(new.production_org, null, 'qr_closed', 'The planner went another way on ' || b.title, '/requests');
    end if;
  end if;
  return new;
end $$;
create trigger quote_requests_notify after insert or update on public.quote_requests for each row execute function public.trg_quote_requests_notify();

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('qr_answer' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''qr_answer'', ''Answer quote request: '' || b.title, b.title, ''/requests'', b.deadline
    from public.quote_requests q join public.briefs b on b.id = q.brief_id, me
    where q.status = ''requested'' and b.status = ''open'' and public.is_member(q.production_org)
  union all
  select ''qr_compare'', ''Compare quotes: '' || b.title, b.title, ''/requests'', b.deadline
    from public.briefs b, me
    where b.status = ''open'' and public.is_member(b.planner_org)
      and exists (select 1 from public.quote_requests q where q.brief_id = b.id and q.status = ''quoted'')
\1order by 5 nulls last');
    if position('qr_answer' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

revoke execute on function public.set_org_listing(uuid, boolean, text[], text, text), public.av_directory(text[], text, text),
  public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text), public.respond_quote_request(uuid, numeric, text, boolean, text),
  public.withdraw_quote_request(uuid), public.select_quote_request(uuid), public.close_brief(uuid) from public, anon;
grant execute on function public.set_org_listing(uuid, boolean, text[], text, text), public.av_directory(text[], text, text),
  public.create_brief(text, text, text, date, date, int, text[], date, uuid[], text), public.respond_quote_request(uuid, numeric, text, boolean, text),
  public.withdraw_quote_request(uuid), public.select_quote_request(uuid), public.close_brief(uuid) to authenticated;
revoke execute on function public.trg_quote_requests_notify() from public, anon, authenticated;

-- Fictional listings so the pilot directory isn't empty.
update public.orgs set listed = true, services = array['Full AV production','Audio and microphones','Lighting','Projection and LED walls','Livestreaming and hybrid events'],
  coverage = 'Chicago, Milwaukee, Indianapolis', blurb = 'Fictional pilot company. Corporate meetings and conferences across the Midwest.'
where name = 'Brightline Productions' and not listed;
insert into public.orgs (name, kind, listed, services, coverage, blurb)
select 'Northlight Productions', 'production', true, array['Full AV production','Lighting','Staging and rigging','Breakout room AV'],
  'Chicago, Detroit', 'Fictional pilot company with no members yet. Use it to see how a second bid looks.'
where not exists (select 1 from public.orgs where name = 'Northlight Productions');

-- Listed production companies are a public directory; a production company asked for a quote can see the planner's name.
alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id))
  or (kind = 'labor' and public.is_production_user())
  or (kind = 'production' and listed)
  or exists (select 1 from public.briefs b join public.quote_requests q on q.brief_id = b.id where b.planner_org = orgs.id and public.is_member(q.production_org))
);

-- The policies above recursed (orgs -> briefs -> quote_requests -> briefs) and broke every org lookup.
-- Route the cross-table checks through security-definer helpers instead.
create or replace function public.brief_visible(p_brief uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b where b.id = p_brief and public.is_member(b.planner_org))
      or exists (select 1 from public.quote_requests r where r.brief_id = p_brief and public.is_member(r.production_org));
$$;
create or replace function public.planner_asked_me(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b join public.quote_requests q on q.brief_id = b.id where b.planner_org = p_org and public.is_member(q.production_org));
$$;
create or replace function public.brief_is_mine(p_brief uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.briefs b where b.id = p_brief and public.is_member(b.planner_org));
$$;
alter policy briefs_select on public.briefs using (public.brief_visible(id));
alter policy quote_requests_select on public.quote_requests using (public.is_member(production_org) or public.brief_is_mine(brief_id));
alter policy orgs_select on public.orgs using (
  public.is_member(id)
  or exists (select 1 from public.labor_roster r where r.labor_org = orgs.id and r.user_id = auth.uid())
  or exists (select 1 from public.events e where (e.planner_org = orgs.id or e.production_org = orgs.id or e.labor_org = orgs.id))
  or (kind = 'labor' and public.is_production_user())
  or (kind = 'production' and listed)
  or public.planner_asked_me(id)
);
revoke execute on function public.brief_visible(uuid), public.planner_asked_me(uuid), public.brief_is_mine(uuid) from public, anon;
grant execute on function public.brief_visible(uuid), public.planner_asked_me(uuid), public.brief_is_mine(uuid) to authenticated;
