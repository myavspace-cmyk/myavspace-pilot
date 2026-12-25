-- Account Executive workspace. Apply only through the reviewed migration process.
-- Staff eligibility and assignments are checked live on every request.
create table public.ae_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  permissions text[] not null default '{}'
    check (permissions <@ array['view_accounts','notes','followups','onboarding']::text[]
      and array_position(permissions, null) is null
      and (cardinality(permissions) = 0 or 'view_accounts' = any(permissions))),
  active boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.ae_assignments (
  staff_id uuid not null references public.ae_staff(user_id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  assigned boolean not null default true,
  notes text not null default '' check (char_length(notes) <= 4000),
  follow_up date,
  onboarding text not null default 'not_started' check (onboarding in ('not_started','in_progress','complete')),
  primary key (staff_id, client_id)
);
create table public.ae_activity (
  id bigint generated always as identity primary key,
  actor uuid, client_id uuid, action text not null, at timestamptz not null default now()
);
alter table public.ae_staff enable row level security;
alter table public.ae_assignments enable row level security;
alter table public.ae_activity enable row level security;
revoke all on public.ae_staff, public.ae_assignments, public.ae_activity from public, anon, authenticated;
revoke all on sequence public.ae_activity_id_seq from public, anon, authenticated;
create trigger ae_activity_no_update before update or delete on public.ae_activity
  for each row execute function public.admin_audit_immutable();
create trigger ae_activity_no_truncate before truncate on public.ae_activity
  for each statement execute function public.admin_audit_immutable();

create function public.ae_eligible(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.account_controls c join auth.users u on u.id = c.user_id
    where c.user_id = p_user and c.internal_staff and c.approval = 'approved'
      and not c.blocked and (c.suspended_until is null or c.suspended_until <= now())
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= now())
  )
$$;
create function public.ae_can(p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.ae_eligible(auth.uid()) and exists (
    select 1 from public.ae_staff s where s.user_id = auth.uid() and s.active
      and 'view_accounts' = any(s.permissions) and p_perm = any(s.permissions)
  )
$$;
create function public.ae_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.ae_can('view_accounts')
$$;
create function public.ae_client(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join public.account_controls c on c.user_id = p.id
    where p.id = p_user and not c.internal_staff and c.approval = 'approved'
      and not c.blocked and (c.suspended_until is null or c.suspended_until <= now())
      and public.account_category(p.id) <> 'internal')
$$;

-- Only a freshly verified Super Admin may administer grants and assignments.
create function public.ae_admin_directory() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_super(false);
  return jsonb_build_object(
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name,
      'email', p.email, 'active', coalesce(s.active,false), 'permissions', coalesce(s.permissions,'{}'),
      'clients', coalesce((select jsonb_agg(a.client_id) from public.ae_assignments a where a.staff_id = p.id and a.assigned),'[]'::jsonb))
      order by p.full_name) from public.profiles p left join public.ae_staff s on s.user_id = p.id
      where public.ae_eligible(p.id)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name,
      'email', p.email, 'category', public.account_category(p.id)) order by p.full_name)
      from public.profiles p where public.ae_client(p.id)), '[]'::jsonb)
  );
end $$;
create function public.ae_set_staff(p_user uuid, p_active boolean, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare old_row jsonb; perms text[] := coalesce(p_permissions, '{}');
begin
  perform public.admin_require_super(true);
  if p_user = auth.uid() or not public.ae_eligible(p_user) then raise exception 'Choose an approved internal staff member other than yourself'; end if;
  if not coalesce(perms <@ array['view_accounts','notes','followups','onboarding']::text[],false)
     or array_position(perms,null) is not null or (cardinality(perms)>0 and not ('view_accounts'=any(perms)))
     or (p_active and cardinality(perms)=0) then raise exception 'Invalid permissions'; end if;
  select to_jsonb(s) into old_row from public.ae_staff s where user_id = p_user for update;
  insert into public.ae_staff(user_id,active,permissions) values(p_user,coalesce(p_active,false),perms)
    on conflict(user_id) do update set active=excluded.active,permissions=excluded.permissions,updated_at=now();
  perform public.admin_audit_write('ae.staff', 'user', p_user::text, old_row,
    jsonb_build_object('active',p_active,'permissions',perms), null);
end $$;
create function public.ae_assign(p_staff uuid, p_client uuid, p_assigned boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super(true);
  if not exists(select 1 from public.ae_staff where user_id=p_staff) then raise exception 'Save staff permissions first'; end if;
  if p_assigned then
    if not public.ae_eligible(p_staff) or not public.ae_client(p_client) then raise exception 'Invalid staff or client'; end if;
    insert into public.ae_assignments(staff_id,client_id) values(p_staff,p_client)
      on conflict(staff_id,client_id) do update set assigned=true;
  else
    update public.ae_assignments set assigned=false where staff_id=p_staff and client_id=p_client;
  end if;
  perform public.admin_audit_write('ae.assignment', 'user', p_staff::text, null,
    jsonb_build_object('client_id',p_client,'assigned',p_assigned), null);
end $$;

create function public.ae_my_accounts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare perms text[];
begin
  if not public.ae_can('view_accounts') then raise exception 'Account Executive access denied'; end if;
  select permissions into perms from public.ae_staff where user_id=auth.uid();
  return jsonb_build_object('permissions',perms,'accounts',coalesce((
    select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'category',public.account_category(p.id),
      'notes',case when 'notes'=any(perms) then a.notes end,
      'follow_up',case when 'followups'=any(perms) then a.follow_up end,
      'onboarding',case when 'onboarding'=any(perms) then a.onboarding end) order by p.full_name)
    from public.ae_assignments a join public.profiles p on p.id=a.client_id
    where a.staff_id=auth.uid() and a.assigned and public.ae_client(p.id)
  ),'[]'::jsonb));
end $$;
create function public.ae_update(p_client uuid, p_field text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_field is null or p_field not in ('notes','followups','onboarding') or not public.ae_can(p_field)
    then raise exception 'Account Executive access denied'; end if;
  perform 1 from public.ae_staff where user_id=auth.uid() for update;
  if not public.ae_can(p_field) then raise exception 'Account Executive access denied'; end if;
  perform 1 from public.ae_assignments where staff_id=auth.uid() and client_id=p_client and assigned for update;
  if not found or not public.ae_client(p_client) then raise exception 'Account Executive access denied'; end if;
  if p_field='notes' then
    if p_value is null or char_length(p_value)>4000 then raise exception 'Notes must be at most 4000 characters'; end if;
    update public.ae_assignments set notes=p_value where staff_id=auth.uid() and client_id=p_client;
  elsif p_field='followups' then
    update public.ae_assignments set follow_up=nullif(p_value,'')::date where staff_id=auth.uid() and client_id=p_client;
  else
    if p_value is null or p_value not in ('not_started','in_progress','complete') then raise exception 'Invalid onboarding status'; end if;
    update public.ae_assignments set onboarding=p_value where staff_id=auth.uid() and client_id=p_client;
  end if;
  insert into public.ae_activity(actor,client_id,action) values(auth.uid(),p_client,'update.'||p_field);
end $$;

-- No direct table access or PUBLIC execution. Helper functions are private to the definer functions.
revoke all on function public.ae_eligible(uuid), public.ae_can(text), public.ae_client(uuid),
  public.ae_access(), public.ae_admin_directory(), public.ae_set_staff(uuid,boolean,text[]),
  public.ae_assign(uuid,uuid,boolean), public.ae_my_accounts(), public.ae_update(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.ae_access(), public.ae_admin_directory(), public.ae_set_staff(uuid,boolean,text[]),
  public.ae_assign(uuid,uuid,boolean), public.ae_my_accounts(), public.ae_update(uuid,text,text) to authenticated;
