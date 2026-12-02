-- MyAVSpace admin invites: an invite can make someone a platform admin (public.pilot_admins) instead of a company member.
alter table public.pilot_invites add column if not exists platform_admin boolean not null default false;
alter table public.pilot_invites drop constraint if exists pilot_invites_check;
alter table public.pilot_invites add constraint pilot_invites_check check (org_id is not null or freelancer_of is not null or platform_admin);

create or replace function public.accept_pilot_invite() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare inv public.pilot_invites;
begin
  select * into inv from public.pilot_invites i where lower(i.email) = lower(new.email);
  insert into public.profiles (id, full_name, email) values (new.id, coalesce(inv.full_name, split_part(new.email,'@',1)), new.email)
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
