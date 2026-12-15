-- DRAFT ONLY: NOT A MIGRATION. Confidential events (migration 6), per owner decision 6 (#12 7722109781): each company
-- that enables confidentiality controls removal of its OWN restriction; offline copies disabled by default; disclosure
-- paths and removal reasons audited. Confidentiality never widens access: RLS for people on the show is unchanged; it
-- narrows what leaves the show. Verified against stub tables in a throwaway local Postgres 16, never the project database.

-- One restriction per enabling company (the show's production company and/or its planner company).
create table public.event_confidentiality (
  event_id uuid not null references public.events(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  allow_offline boolean not null default false,               -- offline copies disabled by default (decision 6)
  set_by uuid not null default auth.uid(), set_at timestamptz not null default now(),
  primary key (event_id, org_id));
alter table public.event_confidentiality enable row level security;
create policy conf_read on public.event_confidentiality for select to authenticated using (public.event_role(event_id) in ('production', 'planner'));
revoke insert, update, delete, truncate on public.event_confidentiality from anon, authenticated;

-- Append-only audit: every enable, removal (with its reason) and offline change, with the company that made it.
create table public.event_confidentiality_log (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  actor uuid not null default auth.uid(), actor_org uuid not null,
  action text not null check (action in ('on', 'off', 'offline_on', 'offline_off')),
  reason text check (length(reason) <= 500),
  at timestamptz not null default now());
alter table public.event_confidentiality_log enable row level security;
create policy conf_log_read on public.event_confidentiality_log for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and (public.is_org_admin(e.production_org) or public.is_org_admin(e.planner_org))));
revoke insert, update, delete, truncate on public.event_confidentiality_log from anon, authenticated;

create or replace function public.event_is_confidential(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.event_confidentiality where event_id = p_event) $$;
-- Offline copies: always allowed for non-confidential shows; for confidential ones only if EVERY restricting company allows.
create or replace function public.event_offline_allowed(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select not exists (select 1 from public.event_confidentiality where event_id = p_event and not allow_offline) $$;

-- The caller's company on this show, if they are an admin of its production or planner company.
create or replace function public.conf_admin_org(p_event uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when public.is_org_admin(e.production_org) then e.production_org when public.is_org_admin(e.planner_org) then e.planner_org end
  from public.events e where e.id = p_event $$;

create or replace function public.set_event_confidential(p_event uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := public.conf_admin_org(p_event);
begin
  if v_org is null then raise exception 'Only an admin of the show''s production or planner company can change this'; end if;
  if p_on then
    insert into public.event_confidentiality (event_id, org_id) values (p_event, v_org) on conflict do nothing;
    if not found then return; end if;
  else
    if coalesce(trim(p_reason), '') = '' then raise exception 'Say why your company is lifting its restriction'; end if;
    delete from public.event_confidentiality where event_id = p_event and org_id = v_org;   -- only its OWN restriction
    if not found then raise exception 'Your company has no restriction on this show. Another company''s restriction can only be lifted by that company.'; end if;
  end if;
  insert into public.event_confidentiality_log (event_id, actor_org, action, reason) values (p_event, v_org, case when p_on then 'on' else 'off' end, nullif(left(trim(p_reason), 500), ''));
  perform public.log_activity(p_event, case when p_on then 'confidential_on' else 'confidential_off' end, null);
end $$;

create or replace function public.set_event_offline(p_event uuid, p_allow boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := public.conf_admin_org(p_event);
begin
  if v_org is null then raise exception 'Only an admin of the show''s production or planner company can change this'; end if;
  if p_allow and coalesce(trim(p_reason), '') = '' then raise exception 'Say why offline copies are needed'; end if;
  update public.event_confidentiality set allow_offline = p_allow where event_id = p_event and org_id = v_org;
  if not found then raise exception 'Your company has no restriction on this show'; end if;
  insert into public.event_confidentiality_log (event_id, actor_org, action, reason) values (p_event, v_org, case when p_allow then 'offline_on' else 'offline_off' end, nullif(left(trim(p_reason), 500), ''));
end $$;
revoke execute on function public.set_event_confidential(uuid, boolean, text), public.set_event_offline(uuid, boolean, text) from public, anon;
grant execute on function public.set_event_confidential(uuid, boolean, text), public.set_event_offline(uuid, boolean, text),
  public.event_is_confidential(uuid), public.event_offline_allowed(uuid) to authenticated;
revoke execute on function public.conf_admin_org(uuid) from public, anon, authenticated;

-- Name for people OUTSIDE the show (marketplace, email, public profile): never the real name or venue.
create or replace function public.event_public_label(p_event uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when public.event_is_confidential(e.id) then 'Confidential show' || coalesce(', ' || e.city, '') else e.name end
  from public.events e where e.id = p_event $$;

-- Disclosure paths (audited 2026-12-15; each changes in the real migration or app as listed):
--   open_gigs():         today shows event name + venue to every signed-in freelancer -> event_public_label; venue null.
--   pro_profile():       verified work -> position + year + 'Confidential client' only; show_client ignored.
--   email_outbox:        subject and body use event_public_label (the email provider is outside the show).
--   in-app notifications: recipients are on the show already; unchanged.
--   offline copies (#59): /api/offline/* refuses unless event_offline_allowed(); snapshots of confidential shows (when
--                        allowed) drop planner and client names and use the shortest expiry (12 h after the show day).
--   bulletin posts:      audience limited to the show's own companies.
--   reports and exports: confidential shows excluded from cross-company reports and admin exports.
--   ads:                 no targeting or reporting on confidential shows.
--   signed file URLs:    shortest lifetime for confidential shows.
--   direct URLs:         unchanged RLS: people not on the show already get a 404.

-- ROLLBACK: drop functions set_event_confidential, set_event_offline, event_is_confidential, event_offline_allowed,
-- event_public_label, conf_admin_org; drop tables event_confidentiality_log, event_confidentiality; restore open_gigs,
-- pro_profile and the email templates.
