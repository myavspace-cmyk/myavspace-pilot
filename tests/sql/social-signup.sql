-- Run only against an empty disposable PostgreSQL database.
begin;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
create table auth.identities(user_id uuid, provider text, identity_data jsonb);
create table public.orgs(id uuid primary key, name text, kind text);
create table public.pilot_invites(email text, org_id uuid);
create table public.signup_requests(kind text, email text, created_org uuid);
create table public.email_verifications(user_id uuid primary key, method text,
  constraint email_verifications_method_check check (method in ('confirmed_before_change','code_and_password','link_no_password','reset_and_password','admin_confirmed')));
create table public.calls(kind text, email text);
create function public.submit_signup(p_kind text,p_email text,p_name text,p_phone text,p_city text,p_company text,p_company_kind text,p_org uuid,p_note text)
returns void language plpgsql security definer as $$ begin insert into public.calls values(p_kind,p_email); end $$;
create function public.session_active() returns boolean language sql stable as $$ select current_setting('test.active',true) = 'yes' $$;
create function public.session_method_since(text[],timestamptz) returns boolean language sql stable as $$ select current_setting('test.oauth',true) = 'yes' $$;
create function public.user_email_verified(uuid) returns boolean language sql stable as $$ select exists(select 1 from public.email_verifications where user_id = $1) $$;
create function public.finish_verification(uuid,text) returns void language sql as $$ insert into public.email_verifications values($1,$2) $$;
\ir ../../supabase/migrations/20270102133504_social_signup_verification.sql

do $$
begin
  if has_function_privilege('anon','public.complete_social_email_verification()','execute') then raise exception 'Anonymous verification allowed'; end if;
  if has_function_privilege('authenticated','public.submit_signup_original(text,text,text,text,text,text,text,uuid,text)','execute') then raise exception 'Original signup bypass exposed'; end if;
  begin
    perform public.submit_signup('company','owner@gmail.com','Owner','','','Acme','production',null,'');
    raise exception 'Consumer email accepted for company';
  exception when others then
    if sqlerrm <> 'Use your company email address to register a company. Freelancers can use a personal email.' then raise; end if;
  end;
  perform public.submit_signup('company','owner@acme.example','Owner','','','Acme','production',null,'');
  perform public.submit_signup('freelancer','tech@gmail.com','Tech','','','','',null,'');
  perform public.submit_signup('join','staff@gmail.com','Staff','','','','',null,'');
  if (select count(*) from public.calls) <> 3 then raise exception 'Unexpected signup checks'; end if;
end $$;
select set_config('test.uid','00000000-0000-4000-8000-000000000001',true);
select set_config('test.active','yes',true);
select set_config('test.oauth','no',true);
insert into auth.users values ('00000000-0000-4000-8000-000000000001','owner@acme.example',now());
insert into auth.identities values ('00000000-0000-4000-8000-000000000001','google','{"email":"owner@acme.example","email_verified":true}');
do $$ begin
  if public.complete_social_email_verification() <> 'not_social' then raise exception 'Non OAuth accepted'; end if;
end $$;
select set_config('test.oauth','yes',true);
update auth.identities set identity_data = '{"email":"other@acme.example","email_verified":true}';
do $$ begin
  if public.complete_social_email_verification() <> 'email_required' then raise exception 'Mismatched email accepted'; end if;
end $$;
update auth.identities set identity_data = '{"email":"owner@acme.example","email_verified":false}';
do $$ begin
  if public.complete_social_email_verification() <> 'email_required' then raise exception 'Unverified email accepted'; end if;
end $$;
update auth.identities set identity_data = '{"email":"owner@acme.example","email_verified":true}';
insert into auth.identities values ('00000000-0000-4000-8000-000000000001','email','{}');
do $$ begin
  if public.complete_social_email_verification() <> 'email_required' then raise exception 'Password identity bypassed'; end if;
end $$;
delete from auth.identities where provider = 'email';
do $$ begin
  if public.complete_social_email_verification() <> 'verified' then raise exception 'Google verification failed'; end if;
end $$;
delete from public.email_verifications;
update auth.identities set provider = 'apple';
do $$ begin
  if public.complete_social_email_verification() <> 'verified' then raise exception 'Apple verification failed'; end if;
end $$;
select set_config('test.active','no',true);
do $$ begin
  begin
    perform public.complete_social_email_verification();
    raise exception 'Inactive session accepted';
  exception when others then
    if sqlerrm <> 'Sign in first' then raise; end if;
  end;
end $$;
rollback;
