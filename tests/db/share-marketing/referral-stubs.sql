-- Dependencies from the app schema for the referral migration's isolated database test.
create table public.profiles(id uuid primary key references auth.users(id), full_name text);
create table public.labor_roster(user_id uuid not null references auth.users(id), staff boolean not null default false);
create table public.account_controls(user_id uuid primary key references auth.users(id), approval text not null default 'approved',
  blocked boolean not null default false, suspended_until timestamptz);
create table public.notifications(user_id uuid, kind text, title text, link text, read_at timestamptz);
create function public.user_email_verified(uuid) returns boolean language sql stable as $$
  select exists(select 1 from auth.users where id=$1)
$$;
create function public.my_email_verified() returns boolean language sql stable as $$
  select auth.uid() is not null and public.user_email_verified(auth.uid())
$$;
create function public.notify_user(uuid,uuid,text,text,text) returns void language sql as $$
  insert into public.notifications(user_id,kind,title,link) values ($1,$3,$4,$5)
$$;
insert into public.profiles values
 ('10000000-0000-4000-8000-000000000001','Freelancer One'),
 ('10000000-0000-4000-8000-000000000002','Referred Two'),
 ('10000000-0000-4000-8000-000000000003','Staff Three');
insert into public.labor_roster values
 ('10000000-0000-4000-8000-000000000001',false),
 ('10000000-0000-4000-8000-000000000003',true);
insert into auth.users values ('10000000-0000-4000-8000-000000000004',now()+interval '1 minute');
insert into public.profiles values ('10000000-0000-4000-8000-000000000004','Referred Four');
