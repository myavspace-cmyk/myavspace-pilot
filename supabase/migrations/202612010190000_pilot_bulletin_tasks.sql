-- Bulletin (posts) and Tasks (checklists with owners and due dates).
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  author uuid not null references auth.users on delete cascade,
  kind text not null default 'company' check (kind in ('last_minute','company','industry')),
  audience text not null default 'company' check (audience in ('company','crew','everyone')),
  title text not null check (length(title) between 1 and 140),
  body text check (length(body) <= 2000),
  event_id uuid references public.events on delete set null,
  pinned boolean not null default false,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.posts enable row level security;
create index if not exists posts_org_idx on public.posts (org_id, created_at desc);

create or replace function public.can_see_post(p_org uuid, p_audience text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_audience = 'everyone' or public.is_member(p_org)
    or (p_audience = 'crew' and (
      exists (select 1 from public.labor_roster r where r.labor_org = p_org and r.user_id = auth.uid())
      or exists (select 1 from public.offers o join public.events e on e.id = o.event_id
                 where o.freelancer_id = auth.uid() and o.status = 'confirmed' and (e.production_org = p_org or e.labor_org = p_org))));
$$;
create policy posts_select on public.posts for select to authenticated using (removed_at is null and public.can_see_post(org_id, audience));

create or replace function public.save_post(p_org uuid, p_kind text, p_audience text, p_title text, p_body text, p_event uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pid uuid; r record;
begin
  if not public.is_member(p_org) then raise exception 'Only company members can post to the bulletin'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the post a title'; end if;
  if p_kind not in ('last_minute','company','industry') or p_audience not in ('company','crew','everyone') then raise exception 'Pick a post type and audience'; end if;
  if p_event is not null and public.event_role(p_event) is null then raise exception 'You are not on that show'; end if;
  insert into public.posts (org_id, author, kind, audience, title, body, event_id)
  values (p_org, auth.uid(), p_kind, p_audience, left(trim(p_title), 140), nullif(left(trim(p_body), 2000), ''), p_event) returning id into pid;
  if p_kind = 'last_minute' then
    for r in
      select m.user_id from public.memberships m where m.org_id = p_org
      union select l.user_id from public.labor_roster l where l.labor_org = p_org and p_audience <> 'company'
    loop
      perform public.notify_user(r.user_id, p_event, 'post', 'Last-minute: ' || left(trim(p_title), 140), '/bulletin');
    end loop;
  end if;
  return pid;
end $$;

create or replace function public.pin_post(p_post uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  select * into p from public.posts where id = p_post;
  if p.id is null or not public.is_org_admin(p.org_id) then raise exception 'Only a company admin can pin posts'; end if;
  update public.posts set pinned = coalesce(p_pinned, false) where id = p_post;
end $$;

create or replace function public.remove_post(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.posts;
begin
  select * into p from public.posts where id = p_post;
  if p.id is null or (p.author <> auth.uid() and not public.is_org_admin(p.org_id)) then raise exception 'Only the author or a company admin can remove a post'; end if;
  update public.posts set removed_at = now() where id = p_post;
end $$;

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs on delete cascade,
  event_id uuid references public.events on delete cascade,
  title text not null check (length(title) between 1 and 200),
  owner uuid references auth.users on delete set null,
  due date,
  done boolean not null default false,
  done_at timestamptz,
  removed_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);
alter table public.tasks enable row level security;
create policy tasks_select on public.tasks for select to authenticated using (removed_at is null and (public.is_member(org_id) or owner = auth.uid()));

-- People a company can assign: its members, its crew list, and crew confirmed on its shows.
create or replace function public.task_assignees(p_org uuid)
returns table (user_id uuid, full_name text, kind text)
language sql stable security definer set search_path = '' as $$
  select distinct on (p.id) p.id, p.full_name, x.kind from (
    select m.user_id, 'staff' kind from public.memberships m where m.org_id = p_org
    union all select r.user_id, 'crew' from public.labor_roster r where r.labor_org = p_org
    union all select o.freelancer_id, 'crew' from public.offers o join public.events e on e.id = o.event_id
      where o.status = 'confirmed' and (e.production_org = p_org or e.labor_org = p_org)
  ) x join public.profiles p on p.id = x.user_id
  where public.is_member(p_org)
  order by p.id, x.kind desc;
$$;

create or replace function public.save_task(p_org uuid, p_title text, p_owner uuid, p_due date, p_event uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare tid uuid; who text;
begin
  if not public.is_member(p_org) then raise exception 'Only company members can add tasks'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Describe the task'; end if;
  if p_owner is not null and not exists (select 1 from public.task_assignees(p_org) a where a.user_id = p_owner) then raise exception 'Pick someone from your company or crew'; end if;
  if p_event is not null and public.event_role(p_event) not in ('production','labor','planner') then raise exception 'You are not on that show'; end if;
  insert into public.tasks (org_id, event_id, title, owner, due, created_by) values (p_org, p_event, left(trim(p_title), 200), p_owner, p_due, auth.uid()) returning id into tid;
  if p_owner is not null then
    perform public.notify_user(p_owner, p_event, 'task', 'New task for you: ' || left(trim(p_title), 200), '/tasks');
  end if;
  return tid;
end $$;

create or replace function public.set_task_done(p_task uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or (not public.is_member(t.org_id) and t.owner is distinct from auth.uid()) then raise exception 'This task is not yours'; end if;
  update public.tasks set done = coalesce(p_done, false), done_at = case when p_done then now() end where id = p_task;
end $$;

create or replace function public.remove_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or not public.is_member(t.org_id) then raise exception 'Only the company can remove tasks'; end if;
  update public.tasks set removed_at = now() where id = p_task;
end $$;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.action_items()'::regprocedure);
  if position('task_due' in d) = 0 then
    d := regexp_replace(d, '(\s)order by 5 nulls last', '
  union all
  select ''task_due'', ''Task: '' || t.title, coalesce(e.name, o.name), ''/tasks'', t.due
    from public.tasks t join public.orgs o on o.id = t.org_id left join public.events e on e.id = t.event_id, me
    where t.owner = me.uid and t.removed_at is null and not t.done and t.due is not null and t.due <= me.today + 1
\1order by 5 nulls last');
    if position('task_due' in d) = 0 then raise exception 'anchor not found'; end if;
    execute d;
  end if;
end $do$;

revoke execute on function public.can_see_post(uuid, text), public.save_post(uuid, text, text, text, text, uuid), public.pin_post(uuid, boolean), public.remove_post(uuid),
  public.task_assignees(uuid), public.save_task(uuid, text, uuid, date, uuid), public.set_task_done(uuid, boolean), public.remove_task(uuid) from public, anon;
grant execute on function public.can_see_post(uuid, text), public.save_post(uuid, text, text, text, text, uuid), public.pin_post(uuid, boolean), public.remove_post(uuid),
  public.task_assignees(uuid), public.save_task(uuid, text, uuid, date, uuid), public.set_task_done(uuid, boolean), public.remove_task(uuid) to authenticated;

-- Display names for people you see on posts and tasks (names only, never contact details).
create or replace function public.people_names(p_ids uuid[])
returns table (id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name from public.profiles p
  where p.id = any(p_ids) and auth.uid() is not null
    and (exists (select 1 from public.posts x where x.author = p.id and x.removed_at is null and public.can_see_post(x.org_id, x.audience))
      or exists (select 1 from public.tasks t where t.owner = p.id and t.removed_at is null and (public.is_member(t.org_id) or t.owner = auth.uid())));
$$;
revoke execute on function public.people_names(uuid[]) from public, anon;
grant execute on function public.people_names(uuid[]) to authenticated;
