-- Company registrations require a business address. Freelancers and coworkers may use personal email.
-- Keep the original registration checks and effects in one transaction.
alter function public.submit_signup(text,text,text,text,text,text,text,uuid,text) rename to submit_signup_original;
revoke all on function public.submit_signup_original(text,text,text,text,text,text,text,uuid,text) from public, anon, authenticated;

create function public.submit_signup(p_kind text, p_email text, p_name text, p_phone text,
  p_city text, p_company text, p_company_kind text, p_org uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
  domain text := split_part(e, '@', 2);
begin
  if p_kind = 'company' then
    if domain = any(array[
      'gmail.com','googlemail.com','yahoo.com','ymail.com','rocketmail.com',
      'outlook.com','hotmail.com','live.com','msn.com','aol.com',
      'icloud.com','me.com','mac.com','privaterelay.appleid.com',
      'proton.me','protonmail.com','pm.me','mail.com','gmx.com','gmx.net',
      'yahoo.co.uk','yahoo.ca','hotmail.co.uk','outlook.co.uk'
    ]) then
      raise exception 'Use your company email address to register a company. Freelancers can use a personal email.';
    end if;
    -- Retrying an interrupted OAuth flow should reuse the original registration.
    if exists (select 1 from public.signup_requests r join public.orgs o on o.id = r.created_org
      where r.kind = 'company' and lower(r.email) = e
        and lower(trim(o.name)) = lower(trim(p_company))
        and o.kind::text = p_company_kind
        and exists (select 1 from public.pilot_invites i where lower(i.email) = e and i.org_id = o.id)
    ) then return; end if;
  end if;
  perform public.submit_signup_original(p_kind,p_email,p_name,p_phone,p_city,p_company,p_company_kind,p_org,p_note);
end $$;
revoke all on function public.submit_signup(text,text,text,text,text,text,text,uuid,text) from public;
grant execute on function public.submit_signup(text,text,text,text,text,text,text,uuid,text) to anon, authenticated, service_role;

alter table public.email_verifications drop constraint email_verifications_method_check;
alter table public.email_verifications add constraint email_verifications_method_check
  check (method in ('confirmed_before_change','code_and_password','link_no_password','reset_and_password','admin_confirmed','social_oauth'));

-- Only trusted provider identities and a recent OAuth session can verify an inbox.
-- Accounts with a password identity must use the existing verification/recovery flow.
create function public.complete_social_email_verification()
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); e text;
begin
  if uid is null or not public.session_active() then
    raise exception 'Sign in first';
  end if;
  if not public.session_method_since(array['oauth'], now() - interval '15 minutes') then
    return 'not_social';
  end if;
  if public.user_email_verified(uid) then return 'verified'; end if;
  select lower(u.email) into e from auth.users u
    where u.id = uid and u.email_confirmed_at is not null;
  if e is null
    or exists (select 1 from auth.identities i where i.user_id = uid and i.provider = 'email')
    or not exists (select 1 from auth.identities i where i.user_id = uid
      and i.provider in ('google','apple') and lower(i.identity_data->>'email') = e
      and lower(coalesce(i.identity_data->>'email_verified','false')) = 'true')
  then return 'email_required'; end if;
  perform public.finish_verification(uid, 'social_oauth');
  return 'verified';
end $$;
revoke all on function public.complete_social_email_verification() from public, anon;
grant execute on function public.complete_social_email_verification() to authenticated;
