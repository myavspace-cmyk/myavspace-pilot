-- Phase 5: sign-up and approval (replaces invite-only for new people; invites keep working).
-- Three kinds of request, sent from the public /signup page (signed out):
-- * company:    a new planner, production or labor company. MyAVSpace admins approve; that creates the company and
--               makes the requester its admin.
-- * join:       a new coworker at a company already on MyAVSpace. That company's admins approve and pick admin or member.
-- * freelancer: an independent technician. MyAVSpace admins approve. Labor and production companies can then find them
--               (if they turn on "Let companies find me") and add them to their crew lists.
-- Approval writes a pilot_invites row, so the existing invite gate and first-sign-in trigger do the rest.
-- Nobody signed out can read requests; the public can only submit, and search company names to join.

alter table public.pilot_invites add column if not exists independent boolean not null default false;
alter table public.pilot_invites drop constraint if exists pilot_invites_check;
alter table public.pilot_invites add constraint pilot_invites_check
  check (org_id is not null or freelancer_of is not null or platform_admin or independent);

create table public.signup_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('company','join','freelancer')),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  phone text check (phone is null or length(phone) <= 40),
  city text check (city is null or length(city) <= 120),
  company_name text check (company_name is null or length(trim(company_name)) between 2 and 160),
  company_kind public.org_kind,
  org_id uuid references public.orgs(id) on delete cascade,
  note text check (note is null or length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  granted_role text check (granted_role in ('admin','member')),
  created_org uuid references public.orgs(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  decline_reason text check (decline_reason is null or length(decline_reason) <= 400),
  created_at timestamptz not null default now(),
  check (kind <> 'company' or (company_name is not null and company_kind is not null)),
  check (kind <> 'join' or org_id is not null)
);
create unique index signup_requests_one_pending on public.signup_requests (lower(email)) where status = 'pending';
create index signup_requests_org on public.signup_requests (org_id, status);
create index signup_requests_status on public.signup_requests (status, created_at desc);
create index signup_requests_created_org on public.signup_requests (created_org);
create index signup_requests_decided_by on public.signup_requests (decided_by);
alter table public.signup_requests enable row level security;
-- MyAVSpace admins see new-company and freelancer requests; company admins see requests to join their company.
create policy signup_requests_select on public.signup_requests for select to authenticated
  using ((kind in ('company','freelancer') and public.is_pilot_admin()) or (kind = 'join' and public.is_org_admin(org_id)));
revoke all on public.signup_requests from anon, public;
grant select on public.signup_requests to authenticated;

-- ---------- public (signed out) ----------
-- Company names to pick from when asking to join. At least 3 letters; names, kinds and cities only.
create or replace function public.signup_company_search(p_q text)
returns table(org_id uuid, name text, kind text, coverage text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, o.kind::text, o.coverage from public.orgs o
  where length(trim(coalesce(p_q, ''))) >= 3 and o.name ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
    and o.kind in ('planner','production','labor')
  order by o.name limit 8;
$$;

create or replace function public.submit_signup(p_kind text, p_email text, p_name text, p_phone text, p_city text,
  p_company text, p_company_kind text, p_org uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_id uuid;
begin
  if p_kind not in ('company','join','freelancer') then raise exception 'Choose what you are signing up as'; end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter your full name'; end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'That email already has an account. Sign in instead.'; end if;
  if exists (select 1 from public.pilot_invites i where lower(i.email) = v_email) then
    raise exception 'That email is already invited. Sign in with it.'; end if;
  if exists (select 1 from public.signup_requests r where lower(r.email) = v_email and r.status = 'pending') then
    raise exception 'We already have a request from that email. You''ll hear back soon.'; end if;
  if (select count(*) from public.signup_requests r where r.status = 'pending') >= 500 then
    raise exception 'Sign-ups are paused for a moment. Try again later.'; end if;
  if p_kind = 'company' then
    if length(trim(coalesce(p_company, ''))) < 2 then raise exception 'Enter your company name'; end if;
    if p_company_kind not in ('planner','production','labor') then raise exception 'Choose your company type'; end if;
    if exists (select 1 from public.orgs o where lower(trim(o.name)) = lower(trim(p_company))) then
      raise exception 'A company with that name is already on MyAVSpace. Choose "Join my company" instead.'; end if;
  elsif p_kind = 'join' then
    if p_org is null or not exists (select 1 from public.orgs o where o.id = p_org and o.kind in ('planner','production','labor')) then
      raise exception 'Pick your company from the list'; end if;
  end if;
  insert into public.signup_requests (kind, email, full_name, phone, city, company_name, company_kind, org_id, note)
  values (p_kind, v_email, left(trim(p_name), 120), nullif(left(trim(p_phone), 40), ''), nullif(left(trim(p_city), 120), ''),
    case when p_kind = 'company' then left(trim(p_company), 160) end,
    case when p_kind = 'company' then p_company_kind::public.org_kind end,
    case when p_kind = 'join' then p_org end,
    nullif(left(trim(p_note), 1000), ''))
  returning id into v_id;
  -- tell whoever approves it
  if p_kind = 'join' then
    insert into public.notifications (user_id, kind, title, link)
    select m.user_id, 'signup_join', left(trim(p_name) || ' asked to join ' || (select name from public.orgs where id = p_org), 240), '/team'
    from public.memberships m where m.org_id = p_org and m.role = 'admin';
  else
    insert into public.notifications (user_id, kind, title, link)
    select a.user_id, 'signup_new', left(case when p_kind = 'company' then 'New company sign-up: ' || trim(p_company) else 'New freelancer sign-up: ' || trim(p_name) end, 240), '/admin/signups'
    from public.pilot_admins a;
  end if;
end $$;

-- ---------- approving ----------
create or replace function public.decide_signup(p_id uuid, p_approve boolean, p_role text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.signup_requests; v_org uuid;
begin
  select * into r from public.signup_requests where id = p_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.kind = 'join' then
    if not public.is_org_admin(r.org_id) then raise exception 'Only that company''s admins can decide this'; end if;
  elsif not public.is_pilot_admin() then
    raise exception 'Only MyAVSpace admins can decide this';
  end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if not coalesce(p_approve, false) then
    update public.signup_requests set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
    return;
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = lower(r.email)) or exists (select 1 from public.pilot_invites i where lower(i.email) = lower(r.email)) then
    raise exception 'That email already has an account or an invite. Decline this request, or add them from Team & invites.'; end if;
  if r.kind = 'company' then
    if exists (select 1 from public.orgs o where lower(trim(o.name)) = lower(trim(r.company_name))) then
      raise exception 'A company with that name now exists. Decline this request and ask them to join it instead.'; end if;
    insert into public.orgs (name, kind, coverage) values (r.company_name, r.company_kind, r.city) returning id into v_org;
    insert into public.pilot_invites (email, full_name, org_id, role, invited_by) values (lower(r.email), r.full_name, v_org, 'admin', auth.uid());
    update public.signup_requests set status = 'approved', granted_role = 'admin', created_org = v_org, decided_by = auth.uid(), decided_at = now() where id = p_id;
  elsif r.kind = 'join' then
    insert into public.pilot_invites (email, full_name, org_id, role, invited_by)
    values (lower(r.email), r.full_name, r.org_id, case when p_role = 'admin' then 'admin' else 'member' end, auth.uid());
    update public.signup_requests set status = 'approved', granted_role = case when p_role = 'admin' then 'admin' else 'member' end, decided_by = auth.uid(), decided_at = now() where id = p_id;
  else
    insert into public.pilot_invites (email, full_name, independent, invited_by) values (lower(r.email), r.full_name, true, auth.uid());
    update public.signup_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = p_id;
  end if;
end $$;

-- ---------- first sign-in: copy phone and city from the approved request ----------
create or replace function public.accept_pilot_invite() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare inv public.pilot_invites; sr public.signup_requests;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  select * into sr from public.signup_requests s where lower(s.email) = lower(new.email) and s.status = 'approved' order by s.decided_at desc limit 1;
  insert into public.profiles (id, full_name, email, phone, city)
  values (new.id, coalesce(inv.full_name, split_part(new.email,'@',1)), new.email, sr.phone, sr.city)
    on conflict (id) do nothing;
  if inv.org_id is not null then
    insert into public.memberships (org_id, user_id, role) values (inv.org_id, new.id, inv.role) on conflict do nothing;
  end if;
  if inv.freelancer_of is not null then
    insert into public.labor_roster (labor_org, user_id) values (inv.freelancer_of, new.id) on conflict do nothing;
  end if;
  if inv.platform_admin then
    insert into public.pilot_admins (user_id) values (new.id) on conflict do nothing;
    update public.profiles set role_title = coalesce(nullif(role_title, ''), 'MyAVSpace Admin') where id = new.id;
  end if;
  update public.pilot_invites set accepted_at = now() where email = inv.email;
  return new;
end $function$;

-- ---------- to-dos ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('signup_review' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''signup_review'', ''Review sign-up: '' || coalesce(s.company_name, s.full_name), case when s.kind = ''company'' then ''New company'' else ''New freelancer'' end, ''/admin/signups'', null::date
    from public.signup_requests s, me
    where s.status = ''pending'' and s.kind in (''company'',''freelancer'') and public.is_pilot_admin()
  union all
  select ''join_review'', ''Approve or decline: '' || s.full_name, (select o.name from public.orgs o where o.id = s.org_id), ''/team'', null::date
    from public.signup_requests s, me
    where s.status = ''pending'' and s.kind = ''join'' and public.is_org_admin(s.org_id)
\1order by 5 nulls last');
    if position('signup_review' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

revoke execute on function public.signup_company_search(text), public.submit_signup(text, text, text, text, text, text, text, uuid, text),
  public.decide_signup(uuid, boolean, text, text) from public;
grant execute on function public.signup_company_search(text), public.submit_signup(text, text, text, text, text, text, text, uuid, text) to anon, authenticated;
grant execute on function public.decide_signup(uuid, boolean, text, text) to authenticated;
