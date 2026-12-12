-- Room-specific floor plans (Proposal 2, revision 3). Ships OFF (flag floor_plans). NOT applied to the pilot.
-- Depends on 20261213110000_room_run_of_show.sql (event_rooms, ros_can_read, ros_can_edit). Every read and write also
-- requires feature_on('floor_plans'); plan permissions reuse the run-of-show room permissions, so both flags must be on.
-- Upload: reserve (RPC) -> browser upload to the reserved path (storage policy) -> verify (Edge Function, service role,
-- caller's own token) -> publish (RPC, locks the room). Objects are immutable. No automatic deletion of superseded plans.
-- The cleanup job is NOT scheduled here.

insert into public.feature_flags (key, name, description, routes, status, allow_users, rollout_pct)
values ('floor_plans', 'Floor plans', 'Room-specific floor plans', '{}', 'off', '{}', 100) on conflict (key) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-plans', 'room-plans', false, 26214400, array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

create table public.room_plans (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null, room_id uuid not null,
  foreign key (event_id, room_id) references public.event_rooms (event_id, id) on delete cascade,
  version int,
  title text not null check (length(btrim(title)) between 1 and 120),
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg|webp)$'),
  mime text not null check (mime in ('application/pdf','image/png','image/jpeg','image/webp')),
  bytes int not null check (bytes between 1 and 26214400),
  status text not null default 'pending' check (status in ('pending','verified','published','superseded','rejected','deleted')),
  is_current boolean not null default false,
  object_id uuid, object_etag text,                         -- immutable identity recorded by the verifier
  uploaded_by uuid not null references auth.users, created_at timestamptz not null default now(),
  verified_at timestamptz, published_at timestamptz, published_by uuid references auth.users,
  check (storage_path like event_id::text || '/' || room_id::text || '/' || id::text || '.%'),
  check (not is_current or status = 'published'),
  check (status <> 'published' or version is not null),
  check (status not in ('verified','published','superseded') or (object_id is not null and object_etag is not null)),
  unique (room_id, version)
);
create unique index room_plans_one_current on public.room_plans (room_id) where is_current;
create index room_plans_event on public.room_plans (event_id, room_id);
create index room_plans_cleanup on public.room_plans (status, created_at);

create table public.room_plan_pins (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.room_plans on delete cascade,
  x numeric(5,4) not null check (x between 0 and 1), y numeric(5,4) not null check (y between 0 and 1),
  label text not null check (length(btrim(label)) between 1 and 60),
  kind text not null default 'note' check (kind in ('foh','video','power','dock','rigging','stage','note'))
);
create index room_plan_pins_plan on public.room_plan_pins (plan_id);

create table public.plan_notify_log (user_id uuid not null, room_id uuid not null, day date not null, last_sent timestamptz not null,
  primary key (user_id, room_id, day));

-- ---------- permission helpers ----------
create or replace function public.plan_can_read(p_event uuid, p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and public.ros_can_read(p_event, p_room)
$$;
create or replace function public.plan_can_edit(p_event uuid, p_room uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and public.ros_can_edit(p_event, p_room)
$$;
create or replace function public.plan_is_admin(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and exists (select 1 from public.events e join public.memberships m on m.org_id = e.production_org
    where e.id = p_event and m.user_id = (select auth.uid()) and m.role = 'admin')
$$;

-- Storage policy helpers (object name = reserved path). Each includes the flag.
create or replace function public.plan_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and exists (select 1 from public.room_plans p
    where p.storage_path = p_name and p.status = 'pending' and p.uploaded_by = (select auth.uid())
      and p.created_at > now() - interval '30 minutes' and public.plan_can_edit(p.event_id, p.room_id))
$$;
create or replace function public.plan_object_read(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and exists (select 1 from public.room_plans p where p.storage_path = p_name and (
    (p.status in ('published','superseded') and public.plan_can_read(p.event_id, p.room_id))
    or (p.status in ('pending','verified') and p.uploaded_by = (select auth.uid()) and public.plan_can_edit(p.event_id, p.room_id))))
$$;
create or replace function public.plan_object_delete_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.feature_on('floor_plans') and exists (select 1 from public.room_plans p
    where p.storage_path = p_name and p.status in ('pending','rejected') and p.uploaded_by = (select auth.uid()))
$$;

-- ---------- row-level security: reads only; all writes through RPCs ----------
alter table public.room_plans enable row level security;
alter table public.room_plan_pins enable row level security;
alter table public.plan_notify_log enable row level security;
create policy room_plans_select on public.room_plans for select to authenticated using (
  (status in ('published','superseded') and public.plan_can_read(event_id, room_id))
  or (status in ('pending','verified','rejected') and uploaded_by = (select auth.uid()) and public.plan_can_edit(event_id, room_id)));
create policy room_plan_pins_select on public.room_plan_pins for select to authenticated using (exists (
  select 1 from public.room_plans p where p.id = plan_id and p.status in ('published','superseded','verified') and public.plan_can_read(p.event_id, p.room_id)));
revoke all on public.room_plans, public.room_plan_pins, public.plan_notify_log from public, anon, authenticated;
grant select on public.room_plans, public.room_plan_pins to authenticated;
grant select on public.room_plans to service_role;   -- the verifier reads reservations; it writes only through the RPCs below

-- ---------- storage policies (bucket room-plans). No UPDATE policy: objects can't be replaced or upserted. ----------
create policy room_plans_obj_insert on storage.objects for insert to authenticated with check (bucket_id = 'room-plans' and public.plan_upload_ok(name));
create policy room_plans_obj_select on storage.objects for select to authenticated using (bucket_id = 'room-plans' and public.plan_object_read(name));
create policy room_plans_obj_delete on storage.objects for delete to authenticated using (bucket_id = 'room-plans' and public.plan_object_delete_ok(name));

-- ---------- notifications: crew and coordinators in the room, deduplicated per user, room and day ----------
create or replace function public.plan_notify(p_event uuid, p_room uuid, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in
    select distinct o.freelancer_id from public.offers o join public.staffing_requests r on r.id = o.request_id
      where o.event_id = p_event and r.room_id = p_room and o.status = 'confirmed'
    union
    select distinct m.user_id from public.staffing_requests r join public.memberships m on m.org_id = r.labor_org
      where r.event_id = p_event and r.room_id = p_room and (m.role = 'admin' or m.department = 'labor' or r.labor_org <> (select production_org from public.events where id = p_event))
  loop
    insert into public.plan_notify_log as l (user_id, room_id, day, last_sent) values (u, p_room, current_date, now())
      on conflict (user_id, room_id, day) do update set last_sent = now() where l.last_sent < now() - interval '30 minutes';
    if found then perform public.notify_user(u, p_event, 'plan_published', p_title, '/events/' || p_event::text || '?room=' || p_room::text || '#floor-plans'); end if;
  end loop;
end $$;

-- ---------- RPCs (authenticated) ----------
create or replace function public.room_plan_reserve(p_event uuid, p_room uuid, p_title text, p_mime text, p_bytes int)
returns table (plan_id uuid, path text) language plpgsql security definer set search_path = '' as $$
declare v uuid := gen_random_uuid(); ext text; pth text;
begin
  if (select auth.uid()) is null or not public.feature_on('floor_plans') then raise exception 'Floor plans are off'; end if;
  if not exists (select 1 from public.event_rooms where event_id = p_event and id = p_room) then raise exception 'Room not found'; end if;
  if not public.plan_can_edit(p_event, p_room) then raise exception 'Not allowed'; end if;
  ext := case p_mime when 'application/pdf' then 'pdf' when 'image/png' then 'png' when 'image/jpeg' then 'jpg' when 'image/webp' then 'webp' end;
  if ext is null then raise exception 'Upload a PDF, PNG, JPEG or WebP'; end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 26214400 then raise exception 'Files can be up to 25 MB'; end if;
  if (select count(*) from public.room_plans where uploaded_by = (select auth.uid()) and status = 'pending' and created_at > now() - interval '2 hours') >= 10
    then raise exception 'Too many unfinished uploads. Try again later.'; end if;
  pth := p_event::text || '/' || p_room::text || '/' || v::text || '.' || ext;
  insert into public.room_plans (id, event_id, room_id, title, storage_path, mime, bytes, uploaded_by)
    values (v, p_event, p_room, btrim(p_title), pth, p_mime, p_bytes, (select auth.uid()));
  return query select v, pth;
end $$;

create or replace function public.room_plan_publish(p_plan uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.room_plans; o record; nv int; rn text;
begin
  if (select auth.uid()) is null or not public.feature_on('floor_plans') then raise exception 'Floor plans are off'; end if;
  select * into r from public.room_plans where id = p_plan;
  if r.id is null or not public.plan_can_edit(r.event_id, r.room_id) then raise exception 'Not allowed'; end if;
  -- Lock order: parent room, then the room's plans (same order everywhere, so concurrent publishes serialize).
  select name into rn from public.event_rooms where event_id = r.event_id and id = r.room_id for update;
  perform 1 from public.room_plans where room_id = r.room_id order by id for update;
  select * into r from public.room_plans where id = p_plan;
  if r.status <> 'verified' then raise exception 'This upload is not verified'; end if;
  -- The object at the path must still be the exact object the verifier checked.
  select id, metadata->>'eTag' as etag into o from storage.objects where bucket_id = 'room-plans' and name = r.storage_path;
  if o.id is null or o.id <> r.object_id or o.etag is distinct from r.object_etag then raise exception 'The stored file changed after verification'; end if;
  update public.room_plans set is_current = false, status = 'superseded' where room_id = r.room_id and is_current;
  select coalesce(max(version), 0) + 1 into nv from public.room_plans where room_id = r.room_id;
  update public.room_plans set version = nv, is_current = true, status = 'published', published_at = now(), published_by = (select auth.uid()) where id = p_plan;
  insert into public.activity (event_id, actor, action, detail) values (r.event_id, (select auth.uid()), 'plan_published', rn || ' v' || nv || ': ' || r.title);
  perform public.plan_notify(r.event_id, r.room_id, 'Floor plan updated: ' || rn);
  return nv;
end $$;

-- Uploader discards an unfinished upload (row -> deleted; cleanup removes the object).
create or replace function public.room_plan_discard(p_plan uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.feature_on('floor_plans') then raise exception 'Floor plans are off'; end if;
  update public.room_plans set status = 'deleted' where id = p_plan and uploaded_by = (select auth.uid()) and status in ('pending','verified','rejected');
  if not found then raise exception 'Upload not found'; end if;
end $$;

-- Manual removal of an old version by a production admin (never the current one). Nothing does this automatically.
create or replace function public.room_plan_delete_version(p_plan uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.room_plans;
begin
  if (select auth.uid()) is null or not public.feature_on('floor_plans') then raise exception 'Floor plans are off'; end if;
  select * into r from public.room_plans where id = p_plan for update;
  if r.id is null or not public.plan_is_admin(r.event_id) then raise exception 'Only a production admin can remove old versions'; end if;
  if r.is_current or r.status <> 'superseded' then raise exception 'Only an old version can be removed'; end if;
  update public.room_plans set status = 'deleted' where id = p_plan;
  insert into public.activity (event_id, actor, action, detail) values (r.event_id, (select auth.uid()), 'plan_version_removed', 'v' || r.version || ': ' || r.title);
end $$;

create or replace function public.room_plan_pins_replace(p_plan uuid, p_pins jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.room_plans;
begin
  if (select auth.uid()) is null or not public.feature_on('floor_plans') then raise exception 'Floor plans are off'; end if;
  select * into r from public.room_plans where id = p_plan for update;
  if r.id is null or not public.plan_can_edit(r.event_id, r.room_id) then raise exception 'Not allowed'; end if;
  if r.status not in ('verified','published') then raise exception 'Pins go on a verified or published plan'; end if;
  if jsonb_typeof(p_pins) <> 'array' or jsonb_array_length(p_pins) > 200 then raise exception 'Up to 200 pins'; end if;
  delete from public.room_plan_pins where plan_id = p_plan;
  insert into public.room_plan_pins (plan_id, x, y, label, kind)
    select p_plan, (e->>'x')::numeric, (e->>'y')::numeric, btrim(e->>'label'), coalesce(e->>'kind', 'note') from jsonb_array_elements(p_pins) e;
end $$;

-- ---------- service-role only (Edge Functions) ----------
-- Verifier: the actor id comes from the function's own auth.getUser(token). This re-checks, under the row lock, that the
-- reservation is still pending and the actor's, that the actor can still edit the room (flag included), and that the
-- object at the reserved path is the one the function inspected.
create or replace function public.room_plan_mark_verified(p_plan uuid, p_actor uuid, p_object uuid, p_etag text, p_bytes int) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.room_plans; ok boolean; c0 text := current_setting('request.jwt.claims', true); s0 text := current_setting('request.jwt.claim.sub', true);
begin
  select * into r from public.room_plans where id = p_plan for update;
  if r.id is null or r.status <> 'pending' or r.uploaded_by is distinct from p_actor then raise exception 'Upload not found'; end if;
  if p_bytes is distinct from r.bytes or coalesce(p_etag, '') = '' then raise exception 'Size mismatch'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'room-plans' and name = r.storage_path and id = p_object and metadata->>'eTag' = p_etag)
    then raise exception 'Object changed'; end if;
  -- Evaluate the actor's CURRENT rights as that actor (transaction-local), then restore the caller's claims.
  perform set_config('request.jwt.claims', json_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  ok := public.plan_can_edit(r.event_id, r.room_id);
  perform set_config('request.jwt.claims', coalesce(c0, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(s0, ''), true);
  if not ok then raise exception 'Not allowed'; end if;
  update public.room_plans set status = 'verified', verified_at = now(), object_id = p_object, object_etag = p_etag where id = p_plan;
end $$;

create or replace function public.room_plan_mark_rejected(p_plan uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.room_plans set status = 'rejected' where id = p_plan and status = 'pending' and uploaded_by = p_actor;
end $$;

-- Cleanup claim: failed artifacts only. Conditional UPDATE ... RETURNING with SKIP LOCKED, so rows held by a concurrent
-- verify or publish are skipped. Superseded and published rows are never claimed. Returns object paths to delete.
create or replace function public.plans_cleanup_claim(p_limit int) returns table (path text)
language plpgsql security definer set search_path = '' as $$
declare n int := least(greatest(coalesce(p_limit, 1), 1), 500); claimed text[];
begin
  with c as (
    select id from public.room_plans
     where (status = 'pending' and created_at < now() - interval '2 hours')
        or (status = 'rejected' and created_at < now() - interval '24 hours')
        or (status = 'verified' and verified_at < now() - interval '7 days')
     order by created_at limit n for update skip locked),
  u as (update public.room_plans p set status = 'deleted' from c where p.id = c.id and p.status in ('pending','rejected','verified') returning p.storage_path)
  select coalesce(array_agg(storage_path), '{}') into claimed from u;
  return query
    select unnest(claimed)
    union
    -- discarded rows and objects with no row, older than 2 hours (a fresh upload always has a pending row)
    (select o.name from storage.objects o left join public.room_plans p on p.storage_path = o.name
      where o.bucket_id = 'room-plans' and o.created_at < now() - interval '2 hours' and (p.id is null or p.status = 'deleted')
      limit n);
end $$;

-- ---------- grants ----------
revoke execute on function public.plan_can_read(uuid, uuid), public.plan_can_edit(uuid, uuid), public.plan_is_admin(uuid),
  public.plan_upload_ok(text), public.plan_object_read(text), public.plan_object_delete_ok(text), public.plan_notify(uuid, uuid, text),
  public.room_plan_reserve(uuid, uuid, text, text, int), public.room_plan_publish(uuid), public.room_plan_discard(uuid),
  public.room_plan_delete_version(uuid), public.room_plan_pins_replace(uuid, jsonb),
  public.room_plan_mark_verified(uuid, uuid, uuid, text, int), public.room_plan_mark_rejected(uuid, uuid), public.plans_cleanup_claim(int)
  from public, anon, authenticated;
grant execute on function public.plan_can_read(uuid, uuid), public.plan_can_edit(uuid, uuid), public.plan_is_admin(uuid),
  public.plan_upload_ok(text), public.plan_object_read(text), public.plan_object_delete_ok(text),
  public.room_plan_reserve(uuid, uuid, text, text, int), public.room_plan_publish(uuid), public.room_plan_discard(uuid),
  public.room_plan_delete_version(uuid), public.room_plan_pins_replace(uuid, jsonb) to authenticated;
grant execute on function public.room_plan_mark_verified(uuid, uuid, uuid, text, int), public.room_plan_mark_rejected(uuid, uuid),
  public.plans_cleanup_claim(int) to service_role;
