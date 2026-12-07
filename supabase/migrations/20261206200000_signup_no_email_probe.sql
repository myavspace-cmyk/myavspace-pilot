-- Sign-up no longer reveals whether an email is already on MyAVSpace (security review follow-up).
create or replace function public.submit_signup(p_kind text, p_email text, p_name text, p_phone text, p_city text,
  p_company text, p_company_kind text, p_org uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_id uuid;
begin
  if p_kind not in ('company','join','freelancer') then raise exception 'Choose what you are signing up as'; end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter your full name'; end if;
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
  -- An email that already has an account, an invite or a pending request gets the same
  -- "request sent" answer as a new one, so the public form can't be used to test who is on MyAVSpace.
  if exists (select 1 from auth.users u where lower(u.email) = v_email)
     or exists (select 1 from public.pilot_invites i where lower(i.email) = v_email)
     or exists (select 1 from public.signup_requests r where lower(r.email) = v_email and r.status = 'pending') then
    return;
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
