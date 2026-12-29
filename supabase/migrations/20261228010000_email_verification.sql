-- Email verification for password signup (follows 20261227210000_company_signup_approval).
--
-- With email confirmation off in Supabase Auth, every new account is "confirmed" at once, so auth.users.email_confirmed_at
-- no longer proves anyone owns the address. This migration adds MyAVSpace's own proof:
--   * public.email_verifications: one row per account whose owner proved the inbox AND the password in one step
--     (begin_email_verification / finish_email_verification below). Only these functions write it.
--   * Before verification an account has basic use only (own profile and settings, browsing, support, creating a new
--     empty company). It holds NO company membership or roster place, so everything company-scoped is off for it.
--   * After verification: the founder's admin access to their new company, approved join and roster requests, admin
--     notifications about their pending requests, and the platform-admin title are applied.
--   * Company admins never see, and cannot decide, join requests from unverified people.
--   * Gigs, jobs, offers, paid evaluations, promo codes, plans, classes, the freelancer directory and platform-admin
--     invites require a verified email.
--
--   * Fix 2 (review): a verification token records the email it was proved for; finishing requires the account's email to
--     still be that one, and any email change invalidates open tokens and earlier inbox proofs.
--   * Fix 3 (review): protected actions, company access (is_member / is_org_admin) and reads of every row-level-secured
--     table require the request's session to still exist, so a signed-out or revoked session can't use a token it still holds.
--   * E02 (run-005): company and roster access also require a verified email, so an account that holds old membership or
--     roster rows but never verified (for example one created unconfirmed) gets nothing from them: is_member, is_org_admin,
--     the other membership/roster helpers, and a restrictive rule on memberships and labor_roster.
--   * Link-only accounts (no password chosen) also finish by choosing a password: the sign-in service stores a password
--     hash even for them, so every account verifies with an inbox proof plus a password sign-in.
--
-- ORDER: apply this BEFORE turning email confirmation off. The backfill below counts every account confirmed under the
-- current setting (confirmation on) as verified; after the switch, "confirmed" would no longer mean anything.

-- 1. Verification record ------------------------------------------------------------------------------------------------
create table public.email_verifications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null check (email = lower(email)),
  verified_at timestamptz not null default now(),
  method text not null check (method in ('confirmed_before_change', 'code_and_password', 'link_no_password', 'reset_and_password'))
);
alter table public.email_verifications enable row level security;
revoke all on public.email_verifications from public, anon, authenticated;

-- One-time tokens linking the inbox proof to the password proof (only the hash is stored).
create table public.email_verification_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (email = lower(email)),       -- the address the inbox proof was for
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  via_recovery boolean not null default false,
  used_at timestamptz
);
alter table public.email_verification_tokens enable row level security;
revoke all on public.email_verification_tokens from public, anon, authenticated;
create index email_verification_tokens_user_idx on public.email_verification_tokens (user_id);

-- Last email change per account: inbox proofs older than this never count.
create table public.email_address_changes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  changed_at timestamptz not null default now()
);
alter table public.email_address_changes enable row level security;
revoke all on public.email_address_changes from public, anon, authenticated;

-- Backfill: accounts confirmed while confirmation was required really proved their inbox.
insert into public.email_verifications (user_id, email, verified_at, method)
select u.id, lower(u.email), u.email_confirmed_at, 'confirmed_before_change'
from auth.users u where u.email_confirmed_at is not null and u.email is not null
on conflict (user_id) do nothing;

-- 2. Checks ------------------------------------------------------------------------------------------------------------
-- Verified = a verification row for the account's CURRENT email (an email change needs a new verification).
create or replace function public.user_email_verified(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.email_verifications v join auth.users u on u.id = v.user_id
                 where v.user_id = p_user and v.email = lower(u.email));
$$;

-- The request's session still exists for this user (not signed out, revoked or expired). JWTs stay valid until they expire;
-- this makes a removed session stop working at once.
create or replace function public.session_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from auth.sessions s where s.id = public.jwt_session() and s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now()));
$$;

create or replace function public.require_active_session() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.session_active() then
    raise exception 'Your session has ended. Sign in again.' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.require_verified_email() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_active_session();
  if auth.uid() is not null and not public.user_email_verified(auth.uid()) then
    raise exception 'Verify your email first: enter the code we emailed you (Settings > Verify email).' using errcode = 'P0001';
  end if;
end $$;

-- For the app: is the signed-in person verified?
create or replace function public.my_email_verified() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.session_active() and public.user_email_verified(auth.uid());
$$;

-- For company admins' views: a join request is shown only when its email belongs to a verified account.
-- Takes the request id (not an email), and answers only for that company's admins, so it can't be used to probe emails.
create or replace function public.signup_request_ready(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.signup_requests s join auth.users u on lower(u.email) = lower(s.email)
                 where s.id = p_id and public.is_org_admin(s.org_id) and public.user_email_verified(u.id));
$$;

-- 3. Applying access once verified -------------------------------------------------------------------------------------
create or replace function public.grant_verified_access(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare em text; inv public.pilot_invites; r record;
begin
  if not public.user_email_verified(p_user) then return; end if;
  select lower(email) into em from auth.users where id = p_user;
  select * into inv from public.pilot_invites i where lower(i.email) = em;
  -- Founder of a company created by their own signup: admin of that (new, empty) company.
  if inv.org_id is not null and exists (select 1 from public.signup_requests s where lower(s.email) = em
      and s.kind = 'company' and s.status = 'approved' and s.created_org = inv.org_id) then
    insert into public.memberships (org_id, user_id, role) values (inv.org_id, p_user, 'admin') on conflict do nothing;
  end if;
  -- Join and roster requests a company admin already approved.
  for r in select * from public.signup_requests s where lower(s.email) = em and s.kind = 'join' and s.status = 'approved' and s.decided_by is not null loop
    if r.requested_roster then
      insert into public.labor_roster (labor_org, user_id) values (r.org_id, p_user) on conflict do nothing;
    else
      insert into public.memberships (org_id, user_id, role) values (r.org_id, p_user, coalesce(r.granted_role, 'member')) on conflict do nothing;
    end if;
  end loop;
  -- Pending requests become visible now: tell those companies' admins.
  insert into public.notifications (user_id, kind, title, link)
  select m.user_id, 'signup_join', left(s.full_name || case when s.requested_roster then ' asked to join your roster' else ' requested access' end, 240), '/team'
  from public.signup_requests s join public.memberships m on m.org_id = s.org_id and m.role = 'admin'
  where lower(s.email) = em and s.kind = 'join' and s.status = 'pending';
  if inv.platform_admin then
    update public.profiles set role_title = coalesce(nullif(role_title, ''), 'MyAVSpace Admin') where id = p_user;
  end if;
end $$;

-- 4. Proving the inbox and the password --------------------------------------------------------------------------------
-- The current session's sign-in methods (auth.mfa_amr_claims, kept across token refreshes).
create or replace function public.session_method_since(p_methods text[], p_since timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_amr_claims c join auth.sessions s on s.id = c.session_id
                 where c.session_id = public.jwt_session() and s.user_id = auth.uid()
                   and c.authentication_method = any(p_methods) and c.created_at >= p_since);
$$;

create or replace function public.finish_verification(p_user uuid, p_method text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_active_session();
  insert into public.email_verifications (user_id, email, method)
  select u.id, lower(u.email), p_method from auth.users u where u.id = p_user
  on conflict (user_id) do update set email = excluded.email, verified_at = now(), method = excluded.method;
  -- Anyone else signed in to this account (for example someone who registered this email first) is signed out.
  delete from auth.sessions where user_id = p_user and id is distinct from public.jwt_session();
  update public.email_verification_tokens set used_at = now() where user_id = p_user and used_at is null;
  perform public.grant_verified_access(p_user);
end $$;

-- Step 1, in the session created by the emailed code, sign-in link or password-reset link (proves the inbox, <= 15 min).
-- Returns a one-time token for step 2. Every account, including one created by a sign-in link, finishes with a password
-- (the app asks link-only people to choose one first).
create or replace function public.begin_email_verification() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); tok text; recovered boolean; em text; since timestamptz;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform public.require_active_session();
  if public.user_email_verified(uid) then return jsonb_build_object('status', 'verified'); end if;
  -- The proof must be recent AND newer than the account's last email change (a proof is for the address it went to).
  since := greatest(now() - interval '15 minutes', coalesce((select c.changed_at from public.email_address_changes c where c.user_id = uid), '-infinity'));
  if not public.session_method_since(array['otp', 'magiclink', 'recovery', 'invite', 'email/signup'], since) then
    raise exception 'Enter the code from your email first.';
  end if;
  select lower(u.email) into em from auth.users u where u.id = uid;
  if (select count(*) from public.email_verification_tokens t where t.user_id = uid and t.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many attempts. Try again in an hour.';
  end if;
  -- Audit label only (never used for access): taken solely from the sign-in method the sign-in service recorded for THIS
  -- session (auth.mfa_amr_claims). A reset link records 'recovery' -> 'reset_and_password'. A reset typed as a code is
  -- recorded by the sign-in service as 'otp', indistinguishable from any emailed code, so it is labelled 'code_and_password'.
  recovered := public.session_method_since(array['recovery'], since);
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.email_verification_tokens (token_hash, user_id, email, expires_at, via_recovery)
  values (encode(extensions.digest(tok, 'sha256'), 'hex'), uid, em, now() + interval '15 minutes', recovered);
  return jsonb_build_object('status', 'needs_password', 'token', tok, 'recovery', recovered);
end $$;

-- Step 2, in a session signed in WITH THE PASSWORD after step 1, with step 1's token: verified.
-- Someone who only knows the password has no token; someone who only has the inbox has no password session.
create or replace function public.finish_email_verification(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t public.email_verification_tokens;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  select * into t from public.email_verification_tokens
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if not found or t.user_id <> uid or t.used_at is not null or t.expires_at < now() then
    raise exception 'That verification expired. Request a new code.';
  end if;
  perform public.require_active_session();
  if t.email is distinct from (select lower(u.email) from auth.users u where u.id = uid) then
    raise exception 'Your email address changed. Request a new code for the new address.';
  end if;
  if not public.session_method_since(array['password'], t.created_at) then
    raise exception 'Sign in with your password to finish verifying.';
  end if;
  perform public.finish_verification(uid, case when t.via_recovery then 'reset_and_password' else 'code_and_password' end);
  return jsonb_build_object('status', 'verified');
end $$;

-- An email change invalidates open tokens and earlier inbox proofs (the verification row already stops matching).
create or replace function public.email_verification_email_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.email_address_changes (user_id, changed_at) values (new.id, now())
  on conflict (user_id) do update set changed_at = excluded.changed_at;
  update public.email_verification_tokens set used_at = now() where user_id = new.id and used_at is null;
  return new;
end $$;
create trigger email_verification_email_changed after update of email on auth.users
  for each row when (lower(old.email) is distinct from lower(new.email)) execute function public.email_verification_email_changed();

revoke all on function public.user_email_verified(uuid), public.require_verified_email(), public.grant_verified_access(uuid),
  public.session_method_since(text[], timestamptz), public.finish_verification(uuid, text), public.require_active_session(),
  public.email_verification_email_changed() from public, anon, authenticated;
-- Used inside row-level policies, which run as the caller.
revoke all on function public.session_active() from public, anon;
grant execute on function public.session_active() to authenticated;
revoke all on function public.my_email_verified(), public.signup_request_ready(uuid), public.begin_email_verification(),
  public.finish_email_verification(text) from public, anon;
grant execute on function public.my_email_verified(), public.signup_request_ready(uuid), public.begin_email_verification(),
  public.finish_email_verification(text) to authenticated;

-- 5. Signup trigger: no access at account creation; requests wait, hidden, until verification ---------------------------
create or replace function public.accept_pilot_invite()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  inv public.pilot_invites;
  sr public.signup_requests;
  target_org uuid;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  select * into sr from public.signup_requests s
    where lower(s.email) = lower(new.email) and s.status <> 'declined'
    order by s.created_at desc limit 1;
  insert into public.profiles (id, full_name, email, phone, city)
    values (new.id, coalesce(inv.full_name, split_part(new.email,'@',1)), new.email, sr.phone, sr.city)
    on conflict (id) do nothing;
  -- An invite to an existing company becomes a pending request (shown to its admins only after verification).
  target_org := coalesce(inv.freelancer_of, inv.org_id);
  if target_org is not null and not exists (
    select 1 from public.signup_requests s where lower(s.email) = lower(new.email) and s.kind = 'company' and s.status = 'approved' and s.created_org = target_org
  ) and not exists (
    select 1 from public.signup_requests s where lower(s.email) = lower(new.email) and s.kind = 'join' and s.org_id = target_org and s.status in ('pending', 'approved')
  ) then
    insert into public.signup_requests (kind, email, full_name, org_id, requested_roster)
      values ('join', new.email, coalesce(inv.full_name, split_part(new.email,'@',1)), target_org, inv.freelancer_of is not null);
  end if;
  update public.pilot_invites set accepted_at = now() where email = inv.email;
  -- Normally never true for a brand-new account; access is applied by finish_verification.
  perform public.grant_verified_access(new.id);
  return new;
end $function$;

-- 6. Deciding join requests: only for verified requesters --------------------------------------------------------------
create or replace function public.decide_signup(p_id uuid, p_approve boolean, p_role text, p_reason text)
returns void language plpgsql security definer set search_path to '' as $function$
declare r public.signup_requests; v_user uuid; v_role text := case when p_role = 'admin' then 'admin' else 'member' end;
begin
  select * into r from public.signup_requests where id = p_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.kind <> 'join' then raise exception 'Only requests to join a company need a decision'; end if;
  if not public.is_org_admin(r.org_id) then raise exception 'Only that company''s admins can decide this'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(r.email);
  if v_user is null or not public.user_email_verified(v_user) then raise exception 'Request not found'; end if;
  if not coalesce(p_approve, false) then
    update public.signup_requests set status = 'declined', decline_reason = nullif(left(trim(p_reason), 400), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
    return;
  end if;
  if r.requested_roster then
    insert into public.labor_roster (labor_org, user_id) values (r.org_id, v_user) on conflict do nothing;
  else
    insert into public.memberships (org_id, user_id, role) values (r.org_id, v_user, v_role) on conflict do nothing;
  end if;
  update public.signup_requests set status = 'approved', granted_role = v_role, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.notifications (user_id, kind, title, link)
  values (v_user, 'signup_join', left('You''re in: ' || (select name from public.orgs where id = r.org_id), 240), '/');
end $function$;

-- 7. Join requests from unverified people are invisible to company admins ------------------------------------------------
drop policy signup_requests_select on public.signup_requests;
create policy signup_requests_select on public.signup_requests for select to authenticated
  using ((kind in ('company','freelancer') and public.is_pilot_admin()) or (kind = 'join' and public.is_org_admin(org_id) and public.signup_request_ready(id)));

-- 8. Small in-place changes to existing functions (each refuses to apply if the reviewed text isn't found exactly once) --
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare d text; n int;
begin
  d := pg_get_functiondef(p_fn::regprocedure);
  n := (length(d) - length(replace(d, p_old, ''))) / greatest(length(p_old), 1);
  if n <> 1 then raise exception 'email verification: % has the expected text % times (need 1); review before applying', p_fn, n; end if;
  execute replace(d, p_old, p_new);
end $$;
-- A check right after the first "begin" of a plpgsql function.
create function pg_temp.guard(p_fn text, p_stmt text) returns void language plpgsql as $$
declare d text; nd text;
begin
  d := pg_get_functiondef(p_fn::regprocedure);
  if position(p_stmt in d) > 0 then raise exception 'email verification: % already has this check', p_fn; end if;
  nd := regexp_replace(d, '(\$function\$.*?\mbegin\M)', '\1 ' || p_stmt);
  if nd = d then raise exception 'email verification: no begin found in %', p_fn; end if;
  execute nd;
end $$;

-- People acting for themselves: gigs, jobs, offers, paid things, classes.
select pg_temp.guard(f, 'perform public.require_verified_email();') from unnest(array[
  'public.apply_gig(uuid,text)', 'public.apply_job(uuid,text)', 'public.respond_offer(uuid,boolean)',
  'public.request_evaluation(uuid,uuid,text)', 'public.redeem_promo(text)', 'public.choose_sandbox_plan(text,text)',
  'public.register_class(uuid,boolean)']) f;
-- Companies acting on a person: that person must be verified.
select pg_temp.guard('public.send_offer(uuid,uuid,numeric)', 'perform public.require_active_session(); if not public.user_email_verified(p_freelancer) then raise exception ''That person hasn''''t verified their email yet.''; end if;');
select pg_temp.guard('public.add_team_member(uuid,uuid)', 'perform public.require_active_session(); if not public.user_email_verified(p_user) then raise exception ''That person hasn''''t verified their email yet.''; end if;');
select pg_temp.guard('public.add_to_roster(uuid,uuid)', 'perform public.require_active_session(); if not public.user_email_verified(p_user) then raise exception ''That person hasn''''t verified their email yet.''; end if;');
select pg_temp.guard('public.select_applicant(uuid,uuid)', 'perform public.require_active_session(); if not public.user_email_verified(p_user) then raise exception ''That person hasn''''t verified their email yet.''; end if;');
-- Open gigs (with pay) are listed only to verified people; unverified freelancers never appear in the directory.
select pg_temp.patch('public.open_gigs()', 'where auth.uid() is not null', 'where auth.uid() is not null and public.my_email_verified()');
select pg_temp.patch('public.sees_discoverable(uuid)', 'p.discoverable and', 'p.discoverable and public.user_email_verified(p.id) and');
-- Admin dashboard action items: no join reviews for unverified requesters.
select pg_temp.patch('public.action_items()', 'where s.status = ''pending'' and s.kind = ''join'' and public.is_org_admin(s.org_id)',
  'where s.status = ''pending'' and s.kind = ''join'' and public.is_org_admin(s.org_id) and public.signup_request_ready(s.id)');
-- Join requests: admins are notified at signup only when the person is already verified (others at verification).
select pg_temp.patch('public.submit_signup(text,text,text,text,text,text,text,uuid,text)',
  E'from public.memberships m where m.org_id = p_org and m.role = ''admin'';\n    return;',
  E'from public.memberships m where m.org_id = p_org and m.role = ''admin'' and v_user is not null and public.user_email_verified(v_user);\n    return;');
-- Platform admin: "verified" replaces "email confirmed" (which confirmation-off makes meaningless). The token is still required.
select pg_temp.patch('public.admin_session_state()', 'if u.email_confirmed_at is null then return ''unverified''; end if;',
  'if not public.user_email_verified(uid) then return ''unverified''; end if;');
select pg_temp.patch('public.admin_claim_invite(text)', 'if u.email_confirmed_at is null then raise exception',
  'if not public.user_email_verified(auth.uid()) then raise exception');

-- Directory listing: turning it on needs a verified email.
create or replace function public.set_discoverable(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_on, false) then perform public.require_verified_email(); end if;
  update public.profiles set discoverable = coalesce(p_on, false) where id = auth.uid();
end $$;

-- 9. Fix 3 + E02: company access needs a verified email and a live session; protected table reads need a live session -------------------------------------------------
create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid()) and public.my_email_verified();
$$;
create or replace function public.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'admin') and public.my_email_verified();
$$;
-- Every row-level-secured table in public: signed-in requests must come from a live session (restrictive: it only narrows
-- what the existing policies allow; anonymous access and server-side functions are unaffected).
do $$ declare t record; n int := 0; begin
  for t in select c.relname from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity order by c.relname loop
    execute format('create policy session_required on public.%I as restrictive for all to authenticated using ((select public.session_active())) with check ((select public.session_active()))', t.relname);
    n := n + 1;
  end loop;
  raise notice 'session_required added to % tables', n;
end $$;

-- 10. E02: the other membership / roster helpers, and the membership and roster rows themselves -----------------------------
-- Single-statement SQL helpers: the whole answer also requires a verified email (and so a live session).
create function pg_temp.and_verified(p_fn text) returns void language plpgsql as $$
declare d text; src text; body text; n int;
begin
  select prosrc into src from pg_proc where oid = p_fn::regprocedure;
  if position('public.my_email_verified()' in src) > 0 then raise exception 'email verification: % already checks verification', p_fn; end if;
  body := regexp_replace(src, ';\s*$', '');
  if body !~* '^\s*select\s' then raise exception 'email verification: % is not a single select', p_fn; end if;
  d := pg_get_functiondef(p_fn::regprocedure);
  n := (length(d) - length(replace(d, src, ''))) / greatest(length(src), 1);
  if n <> 1 then raise exception 'email verification: % body found % times', p_fn, n; end if;
  execute replace(d, src, E'\n  select coalesce((' || body || E'), false) and public.my_email_verified();\n');
end $$;
select pg_temp.and_verified(f) from unnest(array['public.is_labor_coordinator(uuid)', 'public.is_inhouse_tech(uuid)', 'public.is_production_user()',
  'public.is_warehouse(uuid)', 'public.sees_crew_pay(uuid)', 'public.sees_discoverable(uuid)']) f;
-- can_see_post: posts for everyone stay visible to anyone signed in; only the crew-roster clause needs a verified email.
select pg_temp.patch('public.can_see_post(uuid,text)', 'where r.labor_org = p_org and r.user_id = auth.uid())',
  'where r.labor_org = p_org and r.user_id = auth.uid() and public.my_email_verified())');
-- An unverified person's own membership and roster rows grant nothing, including through table rules that read them directly
-- (orgs_select and profiles_select join memberships / labor_roster on auth.uid()).
create policy verified_own_rows on public.memberships as restrictive for select to authenticated
  using (user_id is distinct from auth.uid() or (select public.my_email_verified()));
create policy verified_own_rows on public.labor_roster as restrictive for select to authenticated
  using (user_id is distinct from auth.uid() or (select public.my_email_verified()));
