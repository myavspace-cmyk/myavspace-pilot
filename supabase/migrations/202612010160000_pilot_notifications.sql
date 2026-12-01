-- Phase 8: notifications (stored, per user) and Action Required (computed live).
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  event_id uuid references public.events on delete cascade,
  kind text not null,
  title text not null,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());

create or replace function public.notify_user(p_user uuid, p_event uuid, p_kind text, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link)
  select p_user, p_event, p_kind, left(p_title, 240), p_link where p_user is not null and p_user is distinct from auth.uid();
$$;
create or replace function public.notify_org(p_org uuid, p_event uuid, p_kind text, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, event_id, kind, title, link)
  select m.user_id, p_event, p_kind, left(p_title, 240), p_link from public.memberships m
  where p_org is not null and m.org_id = p_org and m.user_id is distinct from auth.uid();
$$;

create or replace function public.mark_notifications_read(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
$$;

-- Offers: new offer, answers, call changes, unavailable.
create or replace function public.trg_offers_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.staffing_requests; e public.events; who text; lnk text;
begin
  select * into r from public.staffing_requests where id = new.request_id;
  select * into e from public.events where id = new.event_id;
  select full_name into who from public.profiles where id = new.freelancer_id;
  lnk := '/events/' || new.event_id;
  if tg_op = 'INSERT' then
    if new.status = 'sent' then perform public.notify_user(new.freelancer_id, new.event_id, 'offer', 'New booking offer: ' || r.position || ' · ' || e.name, '/schedule?v=agenda'); end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status in ('confirmed','declined') and old.status = 'sent' then
      perform public.notify_org(r.labor_org, new.event_id, 'offer_' || new.status, coalesce(who, 'A tech') || ' ' || new.status || ' ' || r.position || ' · ' || e.name, lnk);
      if new.status = 'confirmed' then perform public.notify_org(e.production_org, new.event_id, 'crew_confirmed', coalesce(who, 'Crew') || ' is confirmed for ' || r.position || ' · ' || e.name, lnk); end if;
    elsif new.status = 'unavailable' then
      perform public.notify_org(r.labor_org, new.event_id, 'unavailable', coalesce(who, 'A tech') || ' can''t make the revised call. Send a replacement · ' || e.name, lnk);
      perform public.notify_org(e.production_org, new.event_id, 'unavailable', r.position || ' needs a replacement · ' || e.name, lnk);
    end if;
  end if;
  if new.change_pending and not coalesce(old.change_pending, false) then
    perform public.notify_user(new.freelancer_id, new.event_id, 'call_change', 'Your call changed. Can you make it? · ' || e.name, '/schedule?v=agenda');
  elsif old.change_pending and not new.change_pending and new.status = 'confirmed' then
    perform public.notify_org(r.labor_org, new.event_id, 'call_change_ok', coalesce(who, 'A tech') || ' confirmed the new call · ' || e.name, lnk);
  end if;
  return new;
end $$;
create trigger offers_notify after insert or update on public.offers for each row execute function public.trg_offers_notify();

create or replace function public.trg_quotes_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; lnk text;
begin
  select * into e from public.events where id = new.event_id;
  lnk := '/events/' || new.event_id || '/money';
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status is distinct from 'sent' or old.rev is distinct from new.rev) then
    perform public.notify_org(e.planner_org, new.event_id, 'quote', 'Quote ready for review: ' || new.title || ' rev ' || new.rev || ' · ' || e.name, lnk);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('approved','changes') then
    perform public.notify_org(e.production_org, new.event_id, 'quote_' || new.status,
      case when new.status = 'approved' then 'Quote approved: ' else 'Planner asked for quote changes: ' end || new.title || ' · ' || e.name, lnk);
  end if;
  return new;
end $$;
create trigger quotes_notify after insert or update on public.quotes for each row execute function public.trg_quotes_notify();

create or replace function public.trg_staffing_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  if new.status = 'routed' and old.status is distinct from 'routed' then
    select * into e from public.events where id = new.event_id;
    perform public.notify_org(new.labor_org, new.event_id, 'staffing', 'New staffing request: ' || new.position || ' · ' || e.name, '/events/' || new.event_id);
  end if;
  return new;
end $$;
create trigger staffing_notify after update on public.staffing_requests for each row execute function public.trg_staffing_notify();


-- A new revision on an already-proposed change doesn't change its status, so notify from revisions too.
create or replace function public.trg_change_rev_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.change_requests; e public.events;
begin
  if new.rev_no > 1 then
    select * into c from public.change_requests where id = new.change_id;
    select * into e from public.events where id = new.event_id;
    perform public.notify_org(e.planner_org, new.event_id, 'change_proposed', 'Revision ' || new.rev_no || ' ready for review: ' || c.title || ' · ' || e.name, '/events/' || new.event_id);
  end if;
  return new;
end $$;
create trigger change_rev_notify after insert on public.change_revisions for each row execute function public.trg_change_rev_notify();
create or replace function public.trg_changes_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events; lnk text;
begin
  select * into e from public.events where id = new.event_id;
  lnk := '/events/' || new.event_id;
  if tg_op = 'INSERT' then
    perform public.notify_org(e.production_org, new.event_id, 'change_request', 'Change requested: ' || new.title || ' · ' || e.name, lnk);
  elsif new.status is distinct from old.status then
    if new.status = 'proposed' and not exists (select 1 from public.change_revisions x where x.change_id = new.id and x.rev_no > 1 and x.created_at > now() - interval '5 seconds') then
      perform public.notify_org(e.planner_org, new.event_id, 'change_proposed', 'Change ready for review: ' || new.title || ' · ' || e.name, lnk);
    elsif new.status in ('approved','declined','revisions') then
      perform public.notify_org(e.production_org, new.event_id, 'change_' || new.status,
        'Change ' || case new.status when 'revisions' then 'needs revisions' else new.status end || ': ' || new.title || ' · ' || e.name, lnk);
    end if;
  end if;
  return new;
end $$;
create trigger changes_notify after insert or update on public.change_requests for each row execute function public.trg_changes_notify();

create or replace function public.trg_hours_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o public.offers; r public.staffing_requests; e public.events; who text;
begin
  select * into o from public.offers where id = new.offer_id;
  select * into r from public.staffing_requests where id = o.request_id;
  select * into e from public.events where id = new.event_id;
  select full_name into who from public.profiles where id = o.freelancer_id;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted' or old.submitted_at is distinct from new.submitted_at) then
    perform public.notify_org(r.labor_org, new.event_id, 'hours', coalesce(who, 'A tech') || ' submitted worked hours · ' || e.name, '/events/' || new.event_id);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('approved','correction') then
    perform public.notify_user(o.freelancer_id, new.event_id, 'hours_' || new.status,
      case when new.status = 'approved' then 'Your worked hours were approved · ' else 'Please fix your worked hours · ' end || e.name, '/schedule?v=agenda');
  end if;
  return new;
end $$;
create trigger hours_notify after insert or update on public.worked_hours for each row execute function public.trg_hours_notify();

create or replace function public.trg_invoices_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status is distinct from 'sent') then
    select * into e from public.events where id = new.event_id;
    perform public.notify_org(e.planner_org, new.event_id, 'invoice', 'Invoice ' || new.number || ' sent · ' || e.name, '/events/' || new.event_id || '/money');
  end if;
  return new;
end $$;
create trigger invoices_notify after insert or update on public.invoices for each row execute function public.trg_invoices_notify();

create or replace function public.trg_leads_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  if tg_op = 'INSERT' or old.lead_user is distinct from new.lead_user then
    select * into e from public.events where id = new.event_id;
    perform public.notify_user(new.lead_user, new.event_id, 'lead', 'You''re the check-in lead on ' || to_char(new.work_date, 'Mon DD') || ' · ' || e.name, '/events/' || new.event_id);
  end if;
  return new;
end $$;
create trigger leads_notify after insert or update on public.show_leads for each row execute function public.trg_leads_notify();

-- Action Required: what the caller needs to do now, computed from live data.
create or replace function public.action_items()
returns table (kind text, title text, event_name text, link text, due date)
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() uid, public.pilot_today() today)
  -- Freelancer
  select 'offer', 'Answer booking offer: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'sent' and r.work_date >= me.today
  union all
  select 'call_change', 'Answer call change: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and o.change_pending
  union all
  select 'hours_fix', 'Fix your worked hours', e.name, '/schedule?v=agenda', null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.events e on e.id = w.event_id, me
    where o.freelancer_id = me.uid and w.status = 'correction'
  union all
  select 'hours_due', 'Submit worked hours: ' || r.position, e.name, '/schedule?v=agenda', r.work_date
    from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id, me
    where o.freelancer_id = me.uid and o.status = 'confirmed' and r.work_date < me.today
      and not exists (select 1 from public.worked_hours w where w.offer_id = o.id)
  -- Planner
  union all
  select 'quote', 'Review quote: ' || q.title || ' rev ' || q.rev, e.name, '/events/' || e.id || '/money', q.valid_until
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'sent' and public.is_member(e.planner_org)
  union all
  select 'change', 'Review change: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status = 'proposed' and public.is_member(e.planner_org)
  union all
  select 'invoice', 'Invoice to pay: ' || i.number, e.name, '/events/' || e.id || '/money', i.due_date
    from public.invoices i join public.events e on e.id = i.event_id, me
    where i.status = 'sent' and public.is_member(e.planner_org)
  -- Production
  union all
  select 'quote_fix', 'Revise quote: ' || q.title, e.name, '/events/' || e.id || '/money', null::date
    from public.quotes q join public.events e on e.id = q.event_id, me
    where q.status = 'changes' and public.is_member(e.production_org)
  union all
  select 'change_prep', 'Prepare change revision: ' || c.title, e.name, '/events/' || e.id, null::date
    from public.change_requests c join public.events e on e.id = c.event_id, me
    where c.status in ('requested','revisions') and public.is_member(e.production_org)
  union all
  select 'route', 'Route staffing: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'draft' and public.is_member(e.production_org)
      and exists (select 1 from public.quotes q where q.event_id = e.id and q.status = 'approved')
  -- Labor
  union all
  select 'staff', 'Send an offer: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.is_member(r.labor_org) and r.work_date >= me.today
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
  union all
  select 'replace', 'Send a replacement: ' || r.position, e.name, '/events/' || e.id, r.work_date
    from public.staffing_requests r join public.events e on e.id = r.event_id, me
    where r.status = 'routed' and public.is_member(r.labor_org)
      and exists (select 1 from public.offers o where o.request_id = r.id and o.status = 'unavailable')
      and not exists (select 1 from public.offers o where o.request_id = r.id and o.status in ('sent','confirmed'))
  union all
  select 'hours_review', 'Review worked hours', e.name, '/events/' || e.id, null::date
    from public.worked_hours w join public.offers o on o.id = w.offer_id join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = w.event_id, me
    where w.status = 'submitted' and public.is_member(r.labor_org)
  -- Check-in lead
  union all
  select 'checkin', 'Check in crew', e.name, '/events/' || e.id, l.work_date
    from public.show_leads l join public.events e on e.id = l.event_id, me
    where l.lead_user = me.uid and l.work_date between me.today and me.today + 1
  order by 5 nulls last, 2;
$$;

revoke execute on function public.notify_user(uuid, uuid, text, text, text), public.notify_org(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.mark_notifications_read(uuid), public.action_items() from public, anon;
grant execute on function public.mark_notifications_read(uuid), public.action_items() to authenticated;
