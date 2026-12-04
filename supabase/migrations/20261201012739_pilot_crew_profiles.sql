
alter table public.profiles add column if not exists role_title text;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists skills text[] not null default '{}';
alter table public.profiles add column if not exists bio text;

alter table public.labor_roster add column if not exists default_rate numeric(10,2);
alter table public.labor_roster add column if not exists rate_unit text not null default 'hour' check (rate_unit in ('hour','day'));
alter table public.labor_roster add column if not exists notes text;
alter table public.labor_roster add column if not exists added_at timestamptz not null default now();

-- Production and labor on a show can see the booked crew's profile (for phone numbers on the roster).
create or replace function public.shares_show_as_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.offers o
    where o.freelancer_id = p_user and o.status <> 'declined'
      and public.event_role(o.event_id) in ('production','labor')
  );
$$;

alter policy profiles_select on public.profiles using (
  id = auth.uid()
  or exists (select 1 from public.memberships a join public.memberships b on a.org_id = b.org_id where a.user_id = auth.uid() and b.user_id = profiles.id)
  or exists (select 1 from public.labor_roster r where r.user_id = profiles.id and public.is_member(r.labor_org))
  or public.shares_show_as_staff(profiles.id)
);

-- Phone numbers for the show roster: production and labor only, never the planner.
create or replace function public.event_crew_contacts(p_event uuid)
returns table (offer_id uuid, phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.event_role(p_event) not in ('production','labor') then return; end if;
  return query select o.id, p.phone from public.offers o join public.profiles p on p.id = o.freelancer_id
    where o.event_id = p_event and o.status <> 'declined';
end $$;

-- Labor admins set private terms for people on their crew list.
create or replace function public.set_roster_terms(p_labor_org uuid, p_user uuid, p_rate numeric, p_unit text, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_labor_org) then raise exception 'Only a labor company admin can edit crew terms'; end if;
  update public.labor_roster set default_rate = nullif(p_rate, 0), rate_unit = case when p_unit = 'day' then 'day' else 'hour' end, notes = nullif(trim(p_notes), '')
    where labor_org = p_labor_org and user_id = p_user;
  if not found then raise exception 'That person is not on your crew list'; end if;
end $$;

-- Everyone edits their own profile through this, so the email and id can't be changed.
create or replace function public.update_my_profile(p_full_name text, p_phone text, p_role_title text, p_city text, p_skills text, p_bio text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(trim(p_full_name), '') = '' then raise exception 'Enter your name'; end if;
  update public.profiles set
    full_name = left(trim(p_full_name), 120),
    phone = nullif(left(trim(p_phone), 40), ''),
    role_title = nullif(left(trim(p_role_title), 80), ''),
    city = nullif(left(trim(p_city), 80), ''),
    skills = coalesce((select array_agg(distinct left(trim(x), 40)) from unnest(string_to_array(coalesce(p_skills, ''), ',')) x where trim(x) <> ''), '{}'),
    bio = nullif(left(trim(p_bio), 600), '')
  where id = auth.uid();
end $$;

revoke execute on function public.shares_show_as_staff(uuid) from public, anon;
revoke execute on function public.event_crew_contacts(uuid) from public, anon;
revoke execute on function public.set_roster_terms(uuid, uuid, numeric, text, text) from public, anon;
revoke execute on function public.update_my_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.shares_show_as_staff(uuid), public.event_crew_contacts(uuid), public.set_roster_terms(uuid, uuid, numeric, text, text), public.update_my_profile(text, text, text, text, text, text) to authenticated;

-- Direct profile updates go through update_my_profile only.
alter policy profiles_update_self on public.profiles using (false) with check (false);

-- Fictional crew details for the seeded people.
update public.profiles set role_title = 'A1 Audio Engineer', city = 'Chicago, IL', skills = '{A1 mixing,RF coordination,Dante}', phone = '(312) 555-0141', bio = 'A1 for concerts and corporate general sessions.' where email = 'tech.jordan@example.com';
update public.profiles set role_title = 'Camera Operator', city = 'Evanston, IL', skills = '{Camera ops,IMAG,Steadicam}', phone = '(847) 555-0187', bio = 'Camera and IMAG for corporate events.' where email = 'tech.sam@example.com';
update public.profiles set role_title = 'Crew Coordinator', phone = '(312) 555-0110' where email = 'labor.taylor@example.com';
update public.profiles set role_title = 'Production Manager', phone = '(312) 555-0122' where email = 'production.riley@example.com';
update public.profiles set role_title = 'Event Planner' where email = 'planner.avery@example.com';
update public.labor_roster set default_rate = 55, rate_unit = 'hour' where user_id = (select id from public.profiles where email = 'tech.jordan@example.com');
update public.labor_roster set default_rate = 48, rate_unit = 'hour' where user_id = (select id from public.profiles where email = 'tech.sam@example.com');
