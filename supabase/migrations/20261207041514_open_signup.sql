-- Open sign-up (Kevin, Dec 6): nobody approves new companies or freelancers; everyone may join.
-- * company:    the company is created right away and the person becomes its admin.
-- * freelancer: the account is ready right away. (Technicians are evaluated by a position quiz, built separately.)
-- * join:       the account is ready right away, but they see their company's shows, crew and rates only after one
--               of that company's admins confirms them (Team & invites).
-- The public answer is the same whether or not the email is already on MyAVSpace (no email probing).

create or replace function public.submit_signup(p_kind text, p_email text, p_name text, p_phone text, p_city text,
  p_company text, p_company_kind text, p_org uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_org uuid; v_user uuid; v_invited boolean;
begin
  if p_kind not in ('company','join','freelancer') then raise exception 'Choose what you are signing up as'; end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter your full name'; end if;
  if (select count(*) from public.signup_requests r where r.created_at > now() - interval '1 hour') >= 200 then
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

  select u.id into v_user from auth.users u where lower(u.email) = v_email;
  v_invited := exists (select 1 from public.pilot_invites i where lower(i.email) = v_email);

  if p_kind = 'join' then
    -- one open request per person at a time; already a member means nothing to do
    if exists (select 1 from public.signup_requests r where lower(r.email) = v_email and r.status = 'pending')
       or (v_user is not null and exists (select 1 from public.memberships m where m.user_id = v_user and m.org_id = p_org)) then
      return; end if;
    if v_user is null and not v_invited then
      insert into public.pilot_invites (email, full_name, independent) values (v_email, left(trim(p_name), 120), true);
    end if;
    insert into public.signup_requests (kind, email, full_name, phone, city, org_id, note)
    values ('join', v_email, left(trim(p_name), 120), nullif(left(trim(p_phone), 40), ''), nullif(left(trim(p_city), 120), ''),
      p_org, nullif(left(trim(p_note), 1000), ''));
    insert into public.notifications (user_id, kind, title, link)
    select m.user_id, 'signup_join', left(trim(p_name) || ' asked to join ' || (select name from public.orgs where id = p_org), 240), '/team'
    from public.memberships m where m.org_id = p_org and m.role = 'admin';
    return;
  end if;

  -- company or freelancer: someone already on MyAVSpace just gets their sign-in link (sent by the app)
  if v_user is not null or v_invited then return; end if;

  if p_kind = 'company' then
    insert into public.orgs (name, kind, coverage) values (left(trim(p_company), 160), p_company_kind::public.org_kind, nullif(left(trim(p_city), 120), ''))
    returning id into v_org;
    insert into public.pilot_invites (email, full_name, org_id, role) values (v_email, left(trim(p_name), 120), v_org, 'admin');
  else
    insert into public.pilot_invites (email, full_name, independent) values (v_email, left(trim(p_name), 120), true);
  end if;
  insert into public.signup_requests (kind, email, full_name, phone, city, company_name, company_kind, note, status, granted_role, created_org, decided_at)
  values (p_kind, v_email, left(trim(p_name), 120), nullif(left(trim(p_phone), 40), ''), nullif(left(trim(p_city), 120), ''),
    case when p_kind = 'company' then left(trim(p_company), 160) end,
    case when p_kind = 'company' then p_company_kind::public.org_kind end,
    nullif(left(trim(p_note), 1000), ''), 'approved', case when p_kind = 'company' then 'admin' end, v_org, now());
  -- for the record only; nothing to approve
  insert into public.notifications (user_id, kind, title, link)
  select a.user_id, 'signup_new', left(case when p_kind = 'company' then 'New company joined: ' || trim(p_company) else 'New freelancer joined: ' || trim(p_name) end, 240), '/admin/signups'
  from public.pilot_admins a;
end $$;

-- Company admins confirming a coworker. The person may already have signed in (account without a company yet).
create or replace function public.decide_signup(p_id uuid, p_approve boolean, p_role text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.signup_requests; v_user uuid; v_role text := case when p_role = 'admin' then 'admin' else 'member' end;
begin
  select * into r from public.signup_requests where id = p_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.kind <> 'join' then raise exception 'Only requests to join a company need a decision'; end if;
  if not public.is_org_admin(r.org_id) then raise exception 'Only that company''s admins can decide this'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if not coalesce(p_approve, false) then
    update public.signup_requests set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
    return;
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(r.email);
  if v_user is not null then
    insert into public.memberships (org_id, user_id, role) values (r.org_id, v_user, v_role) on conflict do nothing;
  else
    -- not signed in yet: their first sign-in puts them in the company
    update public.pilot_invites set org_id = r.org_id, role = v_role, independent = false where lower(email) = lower(r.email);
  end if;
  update public.signup_requests set status = 'approved', granted_role = v_role, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.notifications (user_id, kind, title, link)
  select v_user, 'signup_join', left('You''re in: ' || (select name from public.orgs where id = r.org_id), 240), '/'
  where v_user is not null;
end $$;

-- First sign-in: copy phone and city from their sign-up (approved or still waiting on a company admin).
create or replace function public.accept_pilot_invite() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare inv public.pilot_invites; sr public.signup_requests;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  select * into sr from public.signup_requests s where lower(s.email) = lower(new.email) and s.status <> 'declined' order by s.created_at desc limit 1;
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

-- Requests still waiting from before this change go through now, the same as a new sign-up would.
do $do$
declare r public.signup_requests; v_org uuid;
begin
  for r in select * from public.signup_requests where status = 'pending' and kind in ('company','freelancer') loop
    if exists (select 1 from auth.users u where lower(u.email) = lower(r.email)) or exists (select 1 from public.pilot_invites i where lower(i.email) = lower(r.email)) then
      update public.signup_requests set status = 'approved', decided_at = now() where id = r.id; continue; end if;
    if r.kind = 'company' then
      if exists (select 1 from public.orgs o where lower(trim(o.name)) = lower(trim(r.company_name))) then continue; end if;
      insert into public.orgs (name, kind, coverage) values (r.company_name, r.company_kind, r.city) returning id into v_org;
      insert into public.pilot_invites (email, full_name, org_id, role) values (lower(r.email), r.full_name, v_org, 'admin');
      update public.signup_requests set status = 'approved', granted_role = 'admin', created_org = v_org, decided_at = now() where id = r.id;
    else
      insert into public.pilot_invites (email, full_name, independent) values (lower(r.email), r.full_name, true);
      update public.signup_requests set status = 'approved', decided_at = now() where id = r.id;
    end if;
  end loop;
end $do$;
