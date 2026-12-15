-- Stage 6: confidential events and professional profiles. EXECUTABLE DRAFT (throwaway local full schema only). Owner
-- decision 6 (#12 7722109781) and the profiles proposal. Depends on stage 3 (verified work requires approved hours).
-- Apply as ONE transaction. Confidentiality never widens access; it narrows what leaves the show.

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


-- Marketplace: confidential shows appear as 'Confidential show, <city>' with no venue (today: real name and venue to every signed-in freelancer).
CREATE OR REPLACE FUNCTION public.open_gigs()
 RETURNS TABLE(gig_id uuid, event_name text, venue text, city text, "position" text, work_date date, call_time time without time zone, hours numeric, rate numeric, notes text, labor_name text, my_status text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select g.id, public.event_public_label(e.id), case when public.event_is_confidential(e.id) then null else e.venue end, e.city, r.position, r.work_date, r.call_time, r.hours, g.rate, g.notes, o.name,
    (select a.status from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()), g.created_at
  from public.gigs g join public.staffing_requests r on r.id = g.request_id join public.events e on e.id = g.event_id join public.orgs o on o.id = g.labor_org
  where auth.uid() is not null and g.moderated_at is null
    and (g.status = 'open' or exists (select 1 from public.gig_applications a where a.gig_id = g.id and a.user_id = auth.uid()))
    and coalesce(public.event_role(g.event_id), 'freelancer') = 'freelancer'
    and not exists (select 1 from public.memberships m where m.user_id = auth.uid())
  order by r.work_date, r.call_time;
$function$;

-- Email (sent through an outside provider): confidential shows never appear by name. In-app notifications are unchanged.
CREATE OR REPLACE FUNCTION public.trg_notification_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text;
begin
  select key into k from public.email_types where new.kind = any(kinds) and managed_by = 'app' order by sort limit 1;
  if k is not null then
    perform public.email_enqueue(k, new.user_id, 'n:' || new.id, jsonb_build_object('title', case when new.event_id is not null and public.event_is_confidential(new.event_id) then 'Update for ' || public.event_public_label(new.event_id) else new.title end, 'link', new.link), new.event_id, new.id);
  end if;
  return new;
exception when others then
  raise warning 'email enqueue failed for notification %: %', new.id, sqlerrm;
  return new;
end $function$;

-- Professional profiles: opt-in verified work, consented references, expiring and revocable share links.
create table public.profile_verified_work (
  user_id uuid not null references auth.users(id) on delete cascade,
  offer_id uuid not null references public.offers(id) on delete cascade,
  visible boolean not null default true, show_client boolean not null default false,
  created_at timestamptz not null default now(), primary key (user_id, offer_id));
create table public.profile_references (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120), company text check (length(company) <= 120),
  relationship text check (length(relationship) <= 120), contact_email text not null check (length(contact_email) <= 254),
  consent_token_hash bytea, consented_at timestamptz, visible boolean not null default true, hidden_by_admin_at timestamptz,
  created_at timestamptz not null default now());
create table public.profile_share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash bytea not null unique,
  scope jsonb not null default '{}'::jsonb,             -- section -> false hides it from this link
  expires_at timestamptz not null, revoked_at timestamptz, last_used_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '90 days'));
alter table public.profile_verified_work enable row level security;
alter table public.profile_references enable row level security;
alter table public.profile_share_links enable row level security;
revoke all on public.profile_verified_work, public.profile_references, public.profile_share_links from anon, authenticated;
grant select on public.profile_verified_work, public.profile_share_links to authenticated;
grant select (id, user_id, name, company, relationship, consented_at, visible, created_at) on public.profile_references to authenticated;  -- never contact_email
create policy pvw_own on public.profile_verified_work for select to authenticated using (user_id = (select auth.uid()));
create policy pref_own on public.profile_references for select to authenticated using (user_id = (select auth.uid()));
create policy psl_own on public.profile_share_links for select to authenticated using (user_id = (select auth.uid()));

-- Only completed, company-approved work can be shown as verified.
create or replace function public.pro_set_verified_work(p_offer uuid, p_visible boolean, p_show_client boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.offers o join public.events e on e.id = o.event_id
                 join public.worked_hours w on w.offer_id = o.id and w.status = 'approved'
                 where o.id = p_offer and o.freelancer_id = auth.uid() and o.status = 'confirmed' and e.end_date < public.pilot_today()) then
    raise exception 'Only your completed bookings with approved hours can be shown as verified work'; end if;
  insert into public.profile_verified_work (user_id, offer_id, visible, show_client) values (auth.uid(), p_offer, p_visible, p_show_client)
  on conflict (user_id, offer_id) do update set visible = excluded.visible, show_client = excluded.show_client;
end $$;

-- References: the person adds one; the reference confirms through a one-time link before it can appear. Contact details
-- are never shown. Returns the raw token once, for the confirmation email (email sending is a separate, later step).
create or replace function public.pro_add_reference(p_name text, p_company text, p_relationship text, p_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the reference''s email'; end if;
  if (select count(*) from public.profile_references where user_id = auth.uid()) >= 10 then raise exception 'Up to 10 references'; end if;
  insert into public.profile_references (user_id, name, company, relationship, contact_email, consent_token_hash)
  values (auth.uid(), trim(p_name), nullif(trim(p_company), ''), nullif(trim(p_relationship), ''), lower(trim(p_email)), extensions.digest(tok, 'sha256'));
  return tok;
end $$;
create or replace function public.pro_reference_consent(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.profile_references set consented_at = now(), consent_token_hash = null
   where consent_token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and consented_at is null;
  return found;          -- same answer shape for unknown and used tokens
end $$;
create or replace function public.pro_set_reference(p_id uuid, p_visible boolean, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_remove then delete from public.profile_references where id = p_id and user_id = auth.uid();
  else update public.profile_references set visible = p_visible where id = p_id and user_id = auth.uid(); end if;
  if not found then raise exception 'Not found'; end if;
end $$;

-- Share links: random token shown once; only its hash is stored; max 90 days; revocable; scope hides sections.
create or replace function public.pro_share_link_create(p_scope jsonb, p_days int) returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'Choose 1 to 90 days'; end if;
  if (select count(*) from public.profile_share_links where user_id = auth.uid() and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'Up to 20 active links'; end if;
  insert into public.profile_share_links (user_id, token_hash, scope, expires_at)
  values (auth.uid(), extensions.digest(tok, 'sha256'), coalesce(p_scope, '{}'::jsonb), now() + make_interval(days => p_days));
  return tok;
end $$;
create or replace function public.pro_share_link_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profile_share_links set revoked_at = now() where id = p_id and user_id = auth.uid() and revoked_at is null;
  if not found then raise exception 'Not found'; end if;
end $$;
revoke execute on function public.pro_set_verified_work(uuid, boolean, boolean), public.pro_add_reference(text, text, text, text),
  public.pro_set_reference(uuid, boolean, boolean), public.pro_share_link_create(jsonb, int), public.pro_share_link_revoke(uuid) from public, anon;
grant execute on function public.pro_set_verified_work(uuid, boolean, boolean), public.pro_add_reference(text, text, text, text),
  public.pro_set_reference(uuid, boolean, boolean), public.pro_share_link_create(jsonb, int), public.pro_share_link_revoke(uuid) to authenticated;
revoke execute on function public.pro_reference_consent(text) from public;
grant execute on function public.pro_reference_consent(text) to anon, authenticated;   -- the reference may not have an account

-- pro_profile: today's body becomes the internal core (unchanged except the share-link viewer); the public function wraps it.
CREATE OR REPLACE FUNCTION public.pro_profile_core(p_slug text, p_as text DEFAULT NULL::text, p_link boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.profiles; me uuid := auth.uid(); adm boolean := public.is_pilot_admin(); viewer text; vis text; priv jsonb;
  out jsonb; today date := public.pilot_today(); cfg public.profile_config;
begin
  select * into p from public.profiles where slug = lower(p_slug);
  if p.id is null then return null; end if;
  select * into cfg from public.profile_config where id = 1;
  viewer := case
    when me = p.id and coalesce(p_as, 'self') = 'self' then 'self'
    when me = p.id and p_as = 'public' then 'public'
    when me = p.id then 'member'
    when adm and p_as is null then 'admin'
    when p_link then 'member'               -- a valid share link (checked by pro_profile; core is not callable by users)
    when me is null then 'public' else 'member' end;
  priv := p.privacy;
  vis := case when p.visibility_cap = 'hidden' then 'hidden'
              when p.visibility_cap = 'members' and priv->>'visibility' = 'public' then 'members'
              else coalesce(priv->>'visibility', 'members') end;
  if vis = 'public' and not public.pro_feature_ok(p.id, 'public_link') then vis := 'members'; end if;
  if viewer in ('public','member') then
    if p.moderated_at is not null or vis = 'hidden' then return jsonb_build_object('unavailable', true); end if;
    if vis = 'members' and viewer = 'public' then
      return jsonb_build_object('restricted', true, 'name', p.full_name, 'slug', p.slug); end if;
  end if;
  if viewer in ('self','admin') then priv := priv || '{"availability":true,"experience":true,"portfolio":true,"reviews":true}'; end if;

  out := jsonb_build_object(
    'id', p.id, 'slug', p.slug, 'viewer', viewer, 'visibility', vis, 'name', p.full_name, 'role_title', p.role_title,
    'city', p.city, 'state', p.state, 'years', p.years_experience, 'languages', to_jsonb(p.languages), 'work_authorized', p.work_authorized,
    'bio', p.bio, 'website', p.website, 'avatar', p.avatar_path, 'avatar_pos', p.avatar_pos,
    'cover', coalesce(p.cover_path, cfg.default_cover), 'cover_is_default', p.cover_path is null, 'cover_pos', p.cover_pos,
    'travel_ready', p.travel_ready, 'travel_radius', p.travel_radius_mi, 'service_areas', to_jsonb(p.service_areas),
    'account_verified', p.account_verified_at is not null, 'background_check', p.background_check,
    'positions', coalesce((select jsonb_agg(jsonb_build_object('position_id', u.position_id, 'acronym', ap.acronym, 'title', ap.title,
        'department', d.name, 'dept_order', d.display_order, 'level', u.level, 'years', u.years, 'is_preferred', u.is_preferred,
        'verified', exists (select 1 from public.tech_verifications tv where tv.user_id = p.id and tv.position_id = u.position_id),
        'evaluated', exists (select 1 from public.tech_evaluations te where te.user_id = p.id and te.position_id = u.position_id))
        order by u.is_preferred desc, d.display_order, ap.display_order)
      from public.user_positions u join public.av_positions ap on ap.id = u.position_id join public.av_departments d on d.id = ap.department_id
      where u.user_id = p.id and u.removed_at is null), '[]'),
    'skills', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'category', s.category) order by s.category, s.display_order)
      from public.user_skills us join public.av_skills s on s.id = us.skill_id where us.user_id = p.id and us.removed_at is null), '[]'),
    'certs', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'issuer', c.issuer, 'issued_on', c.issued_on, 'expires_on', c.expires_on,
        'status', c.status, 'has_doc', c.document_path is not null and viewer in ('self','admin'),
        'category', coalesce((select ac.category from public.av_certifications ac where ac.id = c.certification_id), 'Other'))
        order by (c.status = 'verified') desc, c.name)
      from public.user_certifications c where c.user_id = p.id and c.removed_at is null and (viewer in ('self','admin') or c.status <> 'rejected')), '[]'));

  if viewer in ('self','admin') or (viewer = 'member' and (priv->>'email')::boolean) then out := out || jsonb_build_object('email', p.email); end if;
  if viewer in ('self','admin') or (viewer = 'member' and (priv->>'phone')::boolean) then out := out || jsonb_build_object('phone', p.phone); end if;
  if viewer in ('self','admin') or (priv->>'rates')::boolean then out := out || jsonb_build_object('day_rate', p.day_rate, 'hourly_rate', p.hourly_rate); end if;

  if (priv->>'experience')::boolean then
    out := out || jsonb_build_object('resume', p.resume_path, 'resume_name', p.resume_name,
      'experience', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.current desc, coalesce(x.end_on, 'infinity'::date) desc, x.start_on desc nulls last)
        from public.profile_experience x where x.user_id = p.id), '[]'));
  end if;
  if (priv->>'portfolio')::boolean then
    out := out || jsonb_build_object('portfolio', coalesce((select jsonb_agg((to_jsonb(x) - 'user_id' - 'moderated_by')
        || jsonb_build_object('client', case when x.hide_client and viewer not in ('self','admin') then null else x.client end)
        order by x.featured desc, x.sort)
      from public.profile_portfolio x where x.user_id = p.id and (x.moderated_at is null or viewer in ('self','admin'))), '[]'));
  end if;
  if (priv->>'availability')::boolean then
    out := out || jsonb_build_object('availability', jsonb_build_object('status', p.availability_status, 'weekdays', to_jsonb(p.avail_weekdays),
      'shifts', to_jsonb(p.pref_shifts),
      'dates', coalesce((select jsonb_agg(jsonb_build_object('d', a.on_date, 'kind', a.kind) || case when viewer = 'self' then jsonb_build_object('note', a.note) else '{}' end order by a.on_date)
        from public.profile_availability a where a.user_id = p.id and a.on_date between today and today + 180), '[]'),
      -- confirmed bookings: dates only for others; the technician also sees which show
      'booked', coalesce((select jsonb_agg(distinct jsonb_build_object('d', r.work_date) || case when viewer = 'self' then jsonb_build_object('event', e.name, 'event_id', e.id, 'position', r.position) else '{}' end)
        from public.offers o join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id
        where o.freelancer_id = p.id and o.status = 'confirmed' and r.work_date between today and today + 180), '[]')));
  else
    out := out || jsonb_build_object('availability', jsonb_build_object('status', null, 'hidden', true));
  end if;
  if (priv->>'reviews')::boolean then
    out := out || jsonb_build_object('reviews', (
      select jsonb_build_object('count', count(*),
        'completed', (select count(*) from public.offers o join public.staffing_requests r on r.id = o.request_id
                      where o.freelancer_id = p.id and o.status = 'confirmed' and r.work_date < today),
        'avg', case when count(*) = 0 then null else jsonb_build_object(
          'overall', round(avg((technical + professionalism + punctuality + communication + teamwork + reliability) / 6.0), 1),
          'technical', round(avg(technical), 1), 'professionalism', round(avg(professionalism), 1), 'punctuality', round(avg(punctuality), 1),
          'communication', round(avg(communication), 1), 'teamwork', round(avg(teamwork), 1), 'reliability', round(avg(reliability), 1)) end,
        'items', coalesce(jsonb_agg(jsonb_build_object('id', cr.id, 'org', og.name, 'event', case when viewer in ('self','admin') then ev.name end, 'date', cr.created_at::date,
            'overall', round((technical + professionalism + punctuality + communication + teamwork + reliability) / 6.0, 1), 'comment', cr.comment,
            'scores', jsonb_build_object('technical', technical, 'professionalism', professionalism, 'punctuality', punctuality,
              'communication', communication, 'teamwork', teamwork, 'reliability', reliability)) order by cr.created_at desc) filter (where cr.id is not null), '[]'))
      from public.crew_reviews cr join public.orgs og on og.id = cr.reviewer_org join public.events ev on ev.id = cr.event_id
      where cr.freelancer_id = p.id and cr.moderated_at is null));
  end if;
  if viewer in ('self','admin') then
    out := out || jsonb_build_object('privacy', p.privacy, 'visibility_cap', p.visibility_cap, 'moderated', p.moderated_reason,
      'completion', public.pro_completion(p.id), 'missing_required', to_jsonb(public.pro_missing_required(p.id)),
      'paid', public.pro_paid(p.id), 'paid_features', to_jsonb(cfg.paid_features), 'free_portfolio_limit', cfg.free_portfolio_limit,
      'day_rate', p.day_rate, 'hourly_rate', p.hourly_rate, 'avail_weekdays', to_jsonb(p.avail_weekdays));
  end if;
  return out;
end $function$;
revoke execute on function public.pro_profile_core(text, text, boolean) from public, anon, authenticated;

drop function public.pro_profile(text, text);
create or replace function public.pro_profile(p_slug text, p_as text default null, p_token text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare p public.profiles; link public.profile_share_links; out jsonb; k text; me uuid := auth.uid(); full_view boolean;
begin
  select * into p from public.profiles where slug = lower(p_slug);
  if p.id is null then return null; end if;
  if p_token is not null then
    select * into link from public.profile_share_links
     where user_id = p.id and token_hash = extensions.digest(p_token, 'sha256') and revoked_at is null and expires_at > now();
    if link.id is null then return jsonb_build_object('unavailable', true); end if;     -- bad, expired and revoked look the same
    update public.profile_share_links set last_used_at = now() where id = link.id;
    out := public.pro_profile_core(p_slug, null, true);
  else
    out := public.pro_profile_core(p_slug, p_as, false);
  end if;
  if out ? 'unavailable' or out ? 'restricted' then return out; end if;
  full_view := me = p.id and coalesce(p_as, 'self') = 'self' or (public.is_pilot_admin() and p_as is null);
  -- Verified work: opt-in items only; never event names, venues, planners, rates or hours; confidential shows reduced.
  out := out || jsonb_build_object('verified_work', coalesce((select jsonb_agg(item order by sort_key desc) from (
    select case when public.event_is_confidential(e.id)
             then jsonb_build_object('position', r.position, 'year', extract(year from e.end_date)::int, 'client', 'Confidential client')
             else jsonb_build_object('position', r.position, 'month', to_char(e.end_date, 'YYYY-MM'), 'city', e.city,
                    'labor_company', lo.name, 'production_company', case when v.show_client then po.name end) end item, e.end_date sort_key
    from public.profile_verified_work v join public.offers o on o.id = v.offer_id
    join public.staffing_requests r on r.id = o.request_id join public.events e on e.id = o.event_id
    left join public.orgs lo on lo.id = r.labor_org left join public.orgs po on po.id = e.production_org
    where v.user_id = p.id and (v.visible or full_view)) x), '[]'::jsonb));
  out := out || jsonb_build_object('references', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'company', f.company, 'relationship', f.relationship))
    from public.profile_references f where f.user_id = p.id and f.consented_at is not null and f.visible and f.hidden_by_admin_at is null), '[]'::jsonb));
  -- Reviews from confidential shows: the reviewing company is not shown to others.
  if not full_view and jsonb_typeof(out->'reviews'->'items') = 'array' then
    out := jsonb_set(out, '{reviews,items}', coalesce((select jsonb_agg(case when public.event_is_confidential(cr.event_id)
        then it || jsonb_build_object('org', 'Confidential client') else it end)
      from jsonb_array_elements(out->'reviews'->'items') it left join public.crew_reviews cr on cr.id = (it->>'id')::uuid), '[]'::jsonb));
  end if;
  -- Share-link scope: sections the person switched off for this link are removed.
  if link.id is not null then
    for k in select key from jsonb_each(link.scope) where value = 'false'::jsonb loop out := out - k; end loop;
  end if;
  return out;
end $$;
revoke execute on function public.pro_profile(text, text, text) from public;
grant execute on function public.pro_profile(text, text, text) to anon, authenticated;

-- ROLLBACK (one transaction): restore pro_profile(text, text) from 20261210120000 (drop pro_profile(text,text,text) and
-- pro_profile_core); restore open_gigs and trg_notification_email; drop the profile functions and tables, the confidential
-- functions and tables event_confidentiality_log, event_confidentiality.
