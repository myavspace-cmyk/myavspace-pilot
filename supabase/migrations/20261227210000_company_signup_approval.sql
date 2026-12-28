-- Require an existing company's administrator to approve access on first signup.
-- Apply before disabling email confirmation in Supabase Auth.
alter table public.signup_requests add column requested_roster boolean not null default false;

create or replace function public.accept_pilot_invite()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  inv public.pilot_invites;
  sr public.signup_requests;
  approved public.signup_requests;
  target_org uuid;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  select * into sr from public.signup_requests s
    where lower(s.email) = lower(new.email) and s.status <> 'declined'
    order by s.created_at desc limit 1;
  insert into public.profiles (id, full_name, email, phone, city)
    values (new.id, coalesce(inv.full_name, split_part(new.email,'@',1)), new.email, sr.phone, sr.city)
    on conflict (id) do nothing;

  -- A newly created company has no previous members or private data.
  if inv.org_id is not null and exists (
    select 1 from public.signup_requests s where lower(s.email) = lower(new.email)
      and s.kind = 'company' and s.status = 'approved' and s.created_org = inv.org_id
  ) then
    insert into public.memberships (org_id, user_id, role) values (inv.org_id, new.id, 'admin') on conflict do nothing;
  else
    target_org := coalesce(inv.freelancer_of, inv.org_id);
    if target_org is not null then
      select * into approved from public.signup_requests s
        where lower(s.email) = lower(new.email) and s.kind = 'join'
          and s.org_id = target_org and s.status = 'approved' and s.decided_by is not null
        order by s.decided_at desc limit 1;
      if found then
        if approved.requested_roster then
          insert into public.labor_roster (labor_org, user_id) values (target_org, new.id) on conflict do nothing;
        else
          insert into public.memberships (org_id, user_id, role)
            values (target_org, new.id, coalesce(approved.granted_role, 'member')) on conflict do nothing;
        end if;
      elsif not exists (
        select 1 from public.signup_requests s where lower(s.email) = lower(new.email)
          and s.kind = 'join' and s.org_id = target_org and s.status = 'pending'
      ) then
        insert into public.signup_requests (kind, email, full_name, org_id, requested_roster)
          values ('join', new.email, coalesce(inv.full_name, split_part(new.email,'@',1)), target_org, inv.freelancer_of is not null);
        insert into public.notifications (user_id, kind, title, link)
          select m.user_id, 'signup_join', left(coalesce(inv.full_name, new.email) || ' requested access', 240), '/team'
          from public.memberships m where m.org_id = target_org and m.role = 'admin';
      end if;
    end if;
  end if;
  if inv.platform_admin then
    update public.profiles set role_title = coalesce(nullif(role_title, ''), 'MyAVSpace Admin') where id = new.id;
  end if;
  update public.pilot_invites set accepted_at = now() where email = inv.email;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.decide_signup(p_id uuid, p_approve boolean, p_role text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if r.requested_roster then
      insert into public.labor_roster (labor_org, user_id) values (r.org_id, v_user) on conflict do nothing;
    else
      insert into public.memberships (org_id, user_id, role) values (r.org_id, v_user, v_role) on conflict do nothing;
    end if;
  else
    -- not signed in yet: their first sign-in puts them in the company
    update public.pilot_invites set org_id = r.org_id, role = v_role, independent = false where lower(email) = lower(r.email);
  end if;
  update public.signup_requests set status = 'approved', granted_role = v_role, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.notifications (user_id, kind, title, link)
  select v_user, 'signup_join', left('You''re in: ' || (select name from public.orgs where id = r.org_id), 240), '/'
  where v_user is not null;
end $function$
;
