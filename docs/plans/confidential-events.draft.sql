-- DRAFT ONLY: NOT A MIGRATION. Confidential events (review package, migration 6 with profiles). Owner controls, audit
-- history, and redaction on every surface that reaches people outside the show. RLS for people ON the show is unchanged:
-- confidentiality never widens access, it only narrows what leaves the show. Verified against stub tables in a throwaway
-- local Postgres 16, never the project database.

alter table public.events
  add column confidential boolean not null default false,
  add column confidential_set_by_org uuid references public.orgs(id),
  add column offline_allowed boolean not null default true;          -- the owner can turn offline copies off for this show

-- Append-only history: who turned it on or off, for which company, why, when.
create table public.event_confidentiality_log (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  actor uuid not null, actor_org uuid not null,
  action text not null check (action in ('on', 'off', 'offline_on', 'offline_off')),
  reason text check (length(reason) <= 500),
  at timestamptz not null default now());
alter table public.event_confidentiality_log enable row level security;
create policy conf_log_read on public.event_confidentiality_log for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and (public.is_org_admin(e.production_org) or public.is_org_admin(e.planner_org))));
revoke insert, update, delete, truncate on public.event_confidentiality_log from anon, authenticated;

-- Owner controls: admins of the event's production company or planner company.
--   * either side may turn confidentiality ON (the stricter setting never waits);
--   * only the side that turned it on may turn it OFF (the other side can't lift a client's or producer's restriction);
--   * a reason is required to turn it off; every change is logged.
create or replace function public.set_event_confidential(p_event uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events; v_org uuid;
begin
  select * into e from public.events where id = p_event for update;
  if e.id is null then raise exception 'Not found'; end if;
  v_org := case when public.is_org_admin(e.production_org) then e.production_org when public.is_org_admin(e.planner_org) then e.planner_org end;
  if v_org is null then raise exception 'Only an admin of the show''s production or planner company can change this'; end if;
  if p_on then
    if e.confidential then return; end if;
    update public.events set confidential = true, confidential_set_by_org = v_org where id = p_event;
  else
    if not e.confidential then return; end if;
    if v_org is distinct from e.confidential_set_by_org then raise exception 'Only the company that made this show confidential can lift it'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Say why this show no longer needs to be confidential'; end if;
    update public.events set confidential = false, confidential_set_by_org = null where id = p_event;
  end if;
  insert into public.event_confidentiality_log (event_id, actor, actor_org, action, reason)
  values (p_event, auth.uid(), v_org, case when p_on then 'on' else 'off' end, nullif(left(trim(p_reason), 500), ''));
  perform public.log_activity(p_event, case when p_on then 'confidential_on' else 'confidential_off' end, null);
end $$;
revoke execute on function public.set_event_confidential(uuid, boolean, text) from public, anon;
grant execute on function public.set_event_confidential(uuid, boolean, text) to authenticated;

create or replace function public.set_event_offline(p_event uuid, p_allowed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if e.id is null or not public.is_org_admin(e.production_org) then raise exception 'Only an admin of the show''s production company can change this'; end if;
  if e.offline_allowed = p_allowed then return; end if;
  update public.events set offline_allowed = p_allowed where id = p_event;
  insert into public.event_confidentiality_log (event_id, actor, actor_org, action) values (p_event, auth.uid(), e.production_org, case when p_allowed then 'offline_on' else 'offline_off' end);
end $$;
revoke execute on function public.set_event_offline(uuid, boolean) from public, anon;
grant execute on function public.set_event_offline(uuid, boolean) to authenticated;

-- Display name for people OUTSIDE the show (marketplace, email subjects, public profile): never the real name or venue.
create or replace function public.event_public_label(e public.events) returns text
language sql stable set search_path = '' as $$
  select case when e.confidential then 'Confidential show' || coalesce(', ' || e.city, '') else e.name end $$;

-- Surfaces (changes to existing functions in the real migration):
--   open_gigs(): event_name -> public.event_public_label(e); venue -> null when e.confidential (city stays, so crew can
--     judge travel). After a person is booked, the show page (RLS) shows the real details as today.
--   pro_profile(): verified work for a confidential event = position + year + 'Confidential client'; no city, labor
--     company, production company or event name; show_client ignored.
--   Email: email_outbox subjects and bodies for confidential events use event_public_label (the email provider is outside
--     the show); in-app notifications to people on the show keep the real name (they can already see it).
--   Offline copies (#59, /api/offline/*): refused when offline_allowed = false; for confidential events the snapshot
--     leaves out planner and client names and uses the shortest expiry (12 h after the show day; never the 48 h cap).
--   Bulletin posts tied to a confidential event: audience limited to the event's own companies.
--   Reports, exports, ads: confidential events excluded from cross-company reports and from any ad targeting.
--   Unauthorized access: no change to RLS (people not on the show already see nothing); signed file URLs for confidential
--     events use the shortest lifetime.

-- ROLLBACK: drop functions set_event_confidential, set_event_offline, event_public_label; drop table
-- event_confidentiality_log; drop columns events.confidential, confidential_set_by_org, offline_allowed; restore
-- open_gigs, pro_profile and the email templates from their migrations.
