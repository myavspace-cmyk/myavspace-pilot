-- Message groups, part 1 (Messages page, switch message_groups). Owner direction, 2027-01-01. Applied to production 2027-01-01 (groups closed).
-- Any member can create a group and share its link; anyone signed in with the link can join, or ask to join when the
-- creator approves members. Only the creator changes settings. Sub admins approve and remove members and take down
-- messages. Platform rules are set by a Super Admin.
--
-- Two switches: the app's message_groups switch, and msg_group_rules.open here, which ships FALSE. While it is false
-- every function below refuses, so applying this changes nothing for members.
-- Money settings (member fee %, who pays card processing, ad share) are only saved. Nothing charges or pays anyone.
-- No direct access to any table: everything goes through the functions, which check the signed-in user each time.
-- Rollback: supabase/rollback/20270101130001_message_groups_rollback.sql (groups and their messages are lost).

create table public.msg_group_rules (
  id boolean primary key default true check (id),
  open boolean not null default false,
  max_groups int not null default 10 check (max_groups between 1 and 100),
  max_members int not null default 500 check (max_members between 2 and 5000),
  max_subadmins int not null default 10 check (max_subadmins between 0 and 50),
  max_message int not null default 2000 check (max_message between 100 and 8000),
  per_minute int not null default 20 check (per_minute between 1 and 120),
  photos boolean not null default true,
  always_approve boolean not null default false,
  reasons text[] not null default array['Spam','Harassment','Inappropriate content','Off topic','Unpaid fee','Fake account','Other'],
  fee_pct numeric(5,2) not null default 15 check (fee_pct between 0 and 100),
  processing_paid_by text not null default 'creator' check (processing_paid_by in ('creator','mavs')),
  ad_share_pct numeric(5,2) check (ad_share_pct between 0 and 100),
  updated_at timestamptz not null default now()
);
insert into public.msg_group_rules (id) values (true);

create table public.msg_groups (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 2 and 60),
  details text not null default '' check (length(details) <= 1000),
  color text not null default '#6d28d9' check (color in ('#6d28d9','#1d4ed8','#0f766e','#15803d','#b45309','#b91c1c','#be185d','#334155')),
  photo_path text,
  created_by uuid references auth.users(id) on delete set null,
  join_mode text not null default 'link' check (join_mode in ('link','approve')),
  post_mode text not null default 'everyone' check (post_mode in ('everyone','admins','chosen')),
  photo_mode text not null default 'everyone' check (photo_mode in ('everyone','admins','chosen')),
  invite_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  invite_on boolean not null default true,
  suspended_at timestamptz, suspend_reason text, closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index msg_groups_creator_idx on public.msg_groups (created_by);

create table public.msg_group_members (
  group_id uuid not null references public.msg_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('creator','admin','member')),
  status text not null default 'active' check (status in ('active','pending','declined','removed','left')),
  can_post boolean not null default false,
  can_photo boolean not null default false,
  muted boolean not null default false,
  last_read bigint not null default 0,
  joined_at timestamptz not null default now(),
  ended_by uuid references auth.users(id) on delete set null, ended_reason text, ended_note text, ended_at timestamptz,
  primary key (group_id, user_id)
);
create index msg_group_members_user_idx on public.msg_group_members (user_id);
create index msg_group_members_ended_by_idx on public.msg_group_members (ended_by);

create table public.msg_group_messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.msg_groups(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  body text not null default '',
  photo_path text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz, deleted_by uuid references auth.users(id) on delete set null,
  check (body <> '' or photo_path is not null)
);
create index msg_group_messages_group_idx on public.msg_group_messages (group_id, id desc);
create index msg_group_messages_author_idx on public.msg_group_messages (author, created_at desc);
create index msg_group_messages_photo_idx on public.msg_group_messages (photo_path) where photo_path is not null;
create index msg_group_messages_deleted_by_idx on public.msg_group_messages (deleted_by);

alter table public.msg_group_rules enable row level security;
alter table public.msg_groups enable row level security;
alter table public.msg_group_members enable row level security;
alter table public.msg_group_messages enable row level security;
revoke all on public.msg_group_rules, public.msg_groups, public.msg_group_members, public.msg_group_messages from public, anon, authenticated;

-- ---------- internal checks (not callable by members) ----------
-- Groups are open and this account is in good standing.
create function public.msg_ready() returns public.msg_group_rules language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules; a record;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into r from public.msg_group_rules;
  if not coalesce(r.open, false) then raise exception 'Groups are turned off right now'; end if;
  select * into a from public.my_account_state();
  if a.approval is distinct from 'approved' or a.blocked or a.suspended_until is not null then raise exception 'Your account can''t use groups right now'; end if;
  return r;
end $$;

-- The caller's role in a group they are active in; null otherwise.
create function public.msg_role(p_group uuid) returns text language sql stable security definer set search_path = '' as $$
  select role from public.msg_group_members where group_id = p_group and user_id = auth.uid() and status = 'active' $$;

create function public.msg_may(p_group uuid, p_what text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select g.closed_at is null and g.suspended_at is null and (m.role in ('creator','admin')
      or case p_what when 'post' then g.post_mode = 'everyone' or (g.post_mode = 'chosen' and m.can_post)
                     when 'photo' then g.photo_mode = 'everyone' or (g.photo_mode = 'chosen' and m.can_photo) end)
      and (p_what <> 'photo' or (select r.photos from public.msg_group_rules r))
    from public.msg_groups g join public.msg_group_members m on m.group_id = g.id
    where g.id = p_group and m.user_id = auth.uid() and m.status = 'active'), false) $$;

-- Locks the group so limits can't be passed by two people at once.
create function public.msg_lock(p_group uuid) returns public.msg_groups language plpgsql security definer set search_path = '' as $$
declare g public.msg_groups;
begin
  select * into g from public.msg_groups where id = p_group for update;
  if not found or public.msg_role(p_group) is null then raise exception 'Group not found'; end if;
  if g.suspended_at is not null then raise exception 'MyAVSpace paused this group'; end if;
  if g.closed_at is not null then raise exception 'This group is closed'; end if;
  return g;
end $$;

-- ---------- members ----------
create function public.my_groups() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'color', g.color, 'photo', g.photo_path, 'role', m.role, 'status', m.status,
      'muted', m.muted, 'paused', g.suspended_at is not null, 'closed', g.closed_at is not null, 'at', coalesce(l.created_at, g.created_at),
      'unread', case when m.status = 'active' then (select count(*) from (select 1 from public.msg_group_messages x where x.group_id = g.id and x.id > m.last_read
         and x.deleted_at is null and x.created_at >= m.joined_at and x.author is distinct from auth.uid() limit 100) q) else 0 end)
      order by coalesce(l.created_at, g.created_at) desc)
    from public.msg_group_members m join public.msg_groups g on g.id = m.group_id
    left join lateral (select x.created_at from public.msg_group_messages x where x.group_id = g.id and m.status = 'active' order by x.id desc limit 1) l on true
    where m.user_id = auth.uid() and m.status in ('active','pending')), '[]');
end $$;

-- One group. Members see names and photos only, never email, phone or pay. Requests and removals: admins only.
-- The invite link goes to the creator and sub admins.
create function public.my_group(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); me text := public.msg_role(p_id); adm boolean;
begin
  if me is null then return null; end if;
  adm := me in ('creator','admin');
  return (select jsonb_build_object('id', g.id, 'title', g.title, 'details', g.details, 'color', g.color, 'photo', g.photo_path, 'role', me,
      'join_mode', case when r.always_approve then 'approve' else g.join_mode end, 'always_approve', r.always_approve, 'post_mode', g.post_mode, 'photo_mode', g.photo_mode,
      'paused', g.suspended_at is not null, 'pause_reason', g.suspend_reason, 'closed', g.closed_at is not null, 'photos_allowed', r.photos,
      'may_post', public.msg_may(g.id, 'post'), 'may_photo', public.msg_may(g.id, 'photo'), 'max_message', r.max_message, 'max_members', r.max_members,
      'muted', (select m.muted from public.msg_group_members m where m.group_id = g.id and m.user_id = auth.uid()),
      'invite', case when adm then jsonb_build_object('token', g.invite_token, 'on', g.invite_on) end,
      'reasons', case when adm then to_jsonb(r.reasons) end,
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(trim(p.full_name), ''), 'Member'), 'avatar_path', p.avatar_path,
          'avatar_pos', p.avatar_pos, 'role', m.role, 'status', m.status, 'can_post', m.can_post, 'can_photo', m.can_photo, 'reason', case when adm then m.ended_reason end)
          order by array_position(array['creator','admin','member'], m.role), lower(p.full_name)), '[]')
        from public.msg_group_members m left join public.profiles p on p.id = m.user_id
        where m.group_id = g.id and (m.status = 'active' or (adm and m.status in ('pending','declined','removed')))))
    from public.msg_groups g where g.id = p_id);
end $$;

-- 50 messages at a time, oldest first, from when the member joined. Deleted ones keep their place without their content.
create function public.my_group_messages(p_id uuid, p_before bigint default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  if public.msg_role(p_id) is null then raise exception 'Group not found'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
    select x.id, x.author, coalesce(nullif(trim(p.full_name), ''), 'Former member') as name, x.created_at as at, x.deleted_at is not null as deleted, x.author is not distinct from auth.uid() as mine,
      case when x.deleted_at is null then x.body else '' end as body, case when x.deleted_at is null then x.photo_path end as photo
    from public.msg_group_messages x join public.msg_group_members m on m.group_id = x.group_id and m.user_id = auth.uid()
    left join public.profiles p on p.id = x.author
    where x.group_id = p_id and x.created_at >= m.joined_at and (p_before is null or x.id < p_before) order by x.id desc limit 50) q), '[]');
end $$;

create function public.msg_group_create(p_title text, p_details text, p_color text) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); v uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('msg_group_create:' || auth.uid()::text, 0));
  if (select count(*) from public.msg_groups where created_by = auth.uid() and closed_at is null) >= r.max_groups then
    raise exception 'You can run up to % groups. Close one first.', r.max_groups; end if;
  if length(trim(coalesce(p_title, ''))) not between 2 and 60 then raise exception 'Group title: 2 to 60 characters'; end if;
  if length(trim(coalesce(p_details, ''))) > 1000 then raise exception 'Group details: 1,000 characters or fewer'; end if;
  insert into public.msg_groups (title, details, color, created_by) values (trim(p_title), trim(coalesce(p_details, '')), coalesce(p_color, '#6d28d9'), auth.uid()) returning id into v;
  insert into public.msg_group_members (group_id, user_id, role) values (v, auth.uid(), 'creator');
  return v;
end $$;

-- Creator only: title, details, color, photo, who joins, who can text, who can add photos.
create function public.msg_group_save(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups := public.msg_lock(p_id); k text; ph text;
begin
  if public.msg_role(p_id) <> 'creator' then raise exception 'Only the group''s creator can change its settings'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('title','details','color','photo','join_mode','post_mode','photo_mode') then raise exception 'Unknown setting %', k; end if;
  end loop;
  if p ? 'title' and length(trim(coalesce(p ->> 'title', ''))) not between 2 and 60 then raise exception 'Group title: 2 to 60 characters'; end if;
  if length(trim(coalesce(p ->> 'details', ''))) > 1000 then raise exception 'Group details: 1,000 characters or fewer'; end if;
  ph := nullif(p ->> 'photo', '');
  if ph is not null and not public.msg_own_photo(p_id, ph) then raise exception 'Upload the photo again'; end if;
  update public.msg_groups set title = case when p ? 'title' then trim(p ->> 'title') else title end, details = case when p ? 'details' then trim(coalesce(p ->> 'details', '')) else details end,
    color = coalesce(p ->> 'color', color), photo_path = case when p ? 'photo' then ph else photo_path end,
    join_mode = coalesce(p ->> 'join_mode', join_mode), post_mode = coalesce(p ->> 'post_mode', post_mode), photo_mode = coalesce(p ->> 'photo_mode', photo_mode) where id = p_id;
end $$;

-- Creator only: turn the link on or off, or replace it (the old link stops working at once).
create function public.msg_group_invite(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups := public.msg_lock(p_id);
begin
  if public.msg_role(p_id) <> 'creator' then raise exception 'Only the group''s creator can change the link'; end if;
  if p_action not in ('on','off','new') then raise exception 'Unknown action'; end if;
  update public.msg_groups set invite_on = p_action <> 'off',
    invite_token = case when p_action = 'new' then replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') else invite_token end where id = p_id;
end $$;

-- What someone holding a link sees before joining. Null when the link doesn't work.
create function public.msg_group_preview(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  return (select jsonb_build_object('id', g.id, 'title', g.title, 'details', g.details, 'color', g.color, 'approve', r.always_approve or g.join_mode = 'approve',
      'members', (select count(*) from public.msg_group_members m where m.group_id = g.id and m.status = 'active'),
      'mine', (select m.status from public.msg_group_members m where m.group_id = g.id and m.user_id = auth.uid()))
    from public.msg_groups g where g.invite_token = p_token and g.invite_on and g.closed_at is null and g.suspended_at is null);
end $$;

create function public.msg_group_join(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups; cur text; st text;
begin
  select * into g from public.msg_groups where invite_token = p_token and invite_on and closed_at is null and suspended_at is null for update;
  if not found then raise exception 'This group link doesn''t work anymore. Ask for a new one.'; end if;
  select status into cur from public.msg_group_members where group_id = g.id and user_id = auth.uid();
  if cur in ('active','pending') then return jsonb_build_object('id', g.id, 'status', cur); end if;
  if cur in ('removed','declined') then raise exception 'You can''t join this group. A group admin has to let you in.'; end if;
  if (select count(*) from public.msg_group_members where group_id = g.id and status in ('active','pending')) >= r.max_members then raise exception 'This group is full'; end if;
  st := case when r.always_approve or g.join_mode = 'approve' then 'pending' else 'active' end;
  insert into public.msg_group_members as m (group_id, user_id, status) values (g.id, auth.uid(), st)
  on conflict (group_id, user_id) do update set status = excluded.status, role = 'member', can_post = false, can_photo = false, joined_at = now();
  if st = 'pending' then
    perform public.notify_user(m.user_id, null, 'group_request', 'Someone asked to join ' || g.title, '/messages/groups/' || g.id || '/settings')
    from public.msg_group_members m where m.group_id = g.id and m.status = 'active' and m.role in ('creator','admin');
  end if;
  return jsonb_build_object('id', g.id, 'status', st);
end $$;

-- Creator and sub admins: approve, decline, remove (with a reason), restore. Creator only: sub admins, who can text or add photos.
create function public.msg_group_member(p_id uuid, p_user uuid, p_action text, p_reason text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups := public.msg_lock(p_id); me text := public.msg_role(p_id); t public.msg_group_members; n text := nullif(trim(coalesce(p_note, '')), '');
begin
  if me not in ('creator','admin') then raise exception 'Only group admins can do that'; end if;
  if p_action not in ('approve','decline','remove','restore') and me <> 'creator' then raise exception 'Only the group''s creator can do that'; end if;
  select * into t from public.msg_group_members where group_id = p_id and user_id = p_user;
  if not found then raise exception 'That person isn''t in this group'; end if;
  if t.role = 'creator' then raise exception 'The creator can''t be changed'; end if;
  if p_user = auth.uid() then raise exception 'You can''t do that to yourself'; end if;
  if p_action in ('approve','restore') then
    if t.status <> all (case when p_action = 'approve' then array['pending'] else array['removed','declined'] end) then raise exception 'Nothing to approve'; end if;
    if p_action = 'restore' and (select count(*) from public.msg_group_members where group_id = p_id and status in ('active','pending')) >= r.max_members then raise exception 'This group is full'; end if;
    update public.msg_group_members set status = 'active', role = 'member', can_post = false, can_photo = false, joined_at = now(), ended_by = null, ended_reason = null, ended_note = null, ended_at = null
      where group_id = p_id and user_id = p_user;
    perform public.notify_user(p_user, null, 'group_joined', 'You''re in: ' || g.title, '/messages/groups/' || p_id);
  elsif p_action = 'decline' then
    if t.status <> 'pending' then raise exception 'Nothing to decline'; end if;
    update public.msg_group_members set status = 'declined', ended_by = auth.uid(), ended_at = now() where group_id = p_id and user_id = p_user;
  elsif p_action = 'remove' then
    if t.status <> 'active' then raise exception 'That person isn''t in this group'; end if;
    if t.role = 'admin' and me <> 'creator' then raise exception 'Only the group''s creator can remove a sub admin'; end if;
    if p_reason is null or not p_reason = any (r.reasons) then raise exception 'Pick a reason for removing them'; end if;
    if p_reason = 'Other' and length(coalesce(n, '')) < 3 then raise exception 'Add a short note for "Other"'; end if;
    update public.msg_group_members set status = 'removed', role = 'member', ended_by = auth.uid(), ended_reason = p_reason, ended_note = left(n, 300), ended_at = now()
      where group_id = p_id and user_id = p_user;
    perform public.notify_user(p_user, null, 'group_removed', 'You were removed from ' || g.title || '. Reason: ' || p_reason || case when n is null then '' else ' (' || left(n, 80) || ')' end || '. Tap to appeal.', '/support/new?kind=appeal');
  elsif t.status <> 'active' then raise exception 'That person isn''t in this group';
  elsif p_action = 'make_admin' then
    if (select count(*) from public.msg_group_members where group_id = p_id and role = 'admin' and status = 'active' and user_id <> p_user) >= r.max_subadmins then
      raise exception 'A group can have up to % sub admins', r.max_subadmins; end if;
    update public.msg_group_members set role = 'admin' where group_id = p_id and user_id = p_user;
    perform public.notify_user(p_user, null, 'group_admin', 'You''re now a sub admin of ' || g.title, '/messages/groups/' || p_id);
  elsif p_action = 'drop_admin' then update public.msg_group_members set role = 'member' where group_id = p_id and user_id = p_user;
  elsif p_action in ('post_on','post_off') then update public.msg_group_members set can_post = p_action = 'post_on' where group_id = p_id and user_id = p_user;
  elsif p_action in ('photo_on','photo_off') then update public.msg_group_members set can_photo = p_action = 'photo_on' where group_id = p_id and user_id = p_user;
  else raise exception 'Unknown action'; end if;
end $$;

-- Posts a message. Members get at most one unread alert per group, without the message text; muted members get none.
create function public.msg_group_post(p_id uuid, p_body text, p_photo text default null) returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); b text := trim(coalesce(p_body, '')); ph text := nullif(p_photo, ''); v bigint;
begin
  if public.msg_role(p_id) is null then raise exception 'Group not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('msg_group_post:' || auth.uid()::text, 0));
  if not public.msg_may(p_id, 'post') then raise exception 'You can''t text in this group'; end if;
  if b = '' and ph is null then raise exception 'Write a message first'; end if;
  if length(b) > r.max_message then raise exception 'Messages can be up to % characters', r.max_message; end if;
  if ph is not null and (not public.msg_may(p_id, 'photo') or not public.msg_own_photo(p_id, ph)) then raise exception 'You can''t add that photo here'; end if;
  if (select count(*) from public.msg_group_messages where author = auth.uid() and created_at > now() - interval '1 minute') >= r.per_minute then
    raise exception 'You''re sending messages too fast. Wait a minute.'; end if;
  insert into public.msg_group_messages (group_id, author, body, photo_path) values (p_id, auth.uid(), b, ph) returning id into v;
  insert into public.notifications (user_id, kind, title, link)
  select m.user_id, 'group_message', 'New messages in ' || g.title, '/messages/groups/' || g.id
  from public.msg_group_members m join public.msg_groups g on g.id = m.group_id
  where m.group_id = p_id and m.status = 'active' and not m.muted and m.user_id <> auth.uid()
    and not exists (select 1 from public.notifications n where n.user_id = m.user_id and n.kind = 'group_message' and n.link = '/messages/groups/' || g.id and n.read_at is null);
  return v;
end $$;

-- Your own message, or any message when you're a group admin. Only the creator takes down the creator's.
create function public.msg_group_unpost(p_message bigint) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); x public.msg_group_messages; me text;
begin
  select * into x from public.msg_group_messages where id = p_message;
  me := public.msg_role(x.group_id);
  if x.id is null or me is null then raise exception 'Message not found'; end if;
  if x.author is distinct from auth.uid() and (me = 'member' or (me = 'admin' and exists (select 1 from public.msg_group_members m
      where m.group_id = x.group_id and m.user_id = x.author and m.role = 'creator'))) then raise exception 'You can''t delete that message'; end if;
  update public.msg_group_messages set deleted_at = now(), deleted_by = auth.uid() where id = p_message and deleted_at is null;
end $$;

create function public.msg_group_me(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); me text := public.msg_role(p_id);
begin
  if p_action = 'cancel' then
    update public.msg_group_members set status = 'left', ended_at = now() where group_id = p_id and user_id = auth.uid() and status = 'pending'; return; end if;
  if me is null then raise exception 'Group not found'; end if;
  if p_action = 'read' then
    update public.msg_group_members set last_read = greatest(last_read, coalesce((select max(id) from public.msg_group_messages where group_id = p_id), 0)) where group_id = p_id and user_id = auth.uid();
    update public.notifications set read_at = now() where user_id = auth.uid() and kind = 'group_message' and link = '/messages/groups/' || p_id and read_at is null;
  elsif p_action in ('mute','unmute') then update public.msg_group_members set muted = p_action = 'mute' where group_id = p_id and user_id = auth.uid();
  elsif p_action = 'leave' then
    if me = 'creator' then raise exception 'You created this group. Close it instead of leaving.'; end if;
    update public.msg_group_members set status = 'left', role = 'member', ended_at = now() where group_id = p_id and user_id = auth.uid();
  elsif p_action = 'close' then
    if me <> 'creator' then raise exception 'Only the group''s creator can close it'; end if;
    update public.msg_groups set closed_at = now(), invite_on = false where id = p_id and closed_at is null;
  else raise exception 'Unknown action'; end if;
end $$;

-- Sends a message to MyAVSpace moderators through the normal support queue, with a copy of what it said.
create function public.msg_group_report(p_message bigint, p_why text) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); x record;
begin
  select m.*, g.title into x from public.msg_group_messages m join public.msg_groups g on g.id = m.group_id
    join public.msg_group_members me on me.group_id = g.id and me.user_id = auth.uid() and me.status = 'active' and m.created_at >= me.joined_at
    where m.id = p_message and m.deleted_at is null;
  if not found then raise exception 'Message not found'; end if;
  return public.support_create('report', 'Group message: ' || x.title, trim(coalesce(p_why, '')) || E'\n\nGroup: ' || x.group_id || E'\nMessage ' || x.id || ' by account ' || coalesce(x.author::text, 'deleted')
    || E'\n' || case when x.photo_path is null then '' else '[photo] ' end || x.body, null, null);
end $$;

-- ---------- photos: private bucket, <group>/<user>/<file> ----------
create function public.msg_own_photo(p_group uuid, p_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_path ~ ('^' || p_group || '/' || auth.uid() || '/[0-9a-f-]{36}\.jpg$') and exists (select 1 from storage.objects o where o.bucket_id = 'group-photos' and o.name = p_path) $$;

create function public.msg_photo_add(p_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g uuid;
begin
  if auth.uid() is null or p_name !~ ('^[0-9a-f-]{36}/' || auth.uid() || '/[0-9a-f-]{36}\.jpg$') then return false; end if;
  perform public.msg_ready();
  g := split_part(p_name, '/', 1)::uuid;
  return public.msg_may(g, 'photo') or public.msg_role(g) = 'creator';
exception when others then return false;
end $$;

create function public.msg_photo_see(p_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/' then return false; end if;
  perform public.msg_ready();
  g := split_part(p_name, '/', 1)::uuid;
  return exists (select 1 from public.msg_group_members m where m.group_id = g and m.user_id = auth.uid() and m.status = 'active' and (
    exists (select 1 from public.msg_groups x where x.id = g and x.photo_path = p_name)
    or exists (select 1 from public.msg_group_messages x where x.group_id = g and x.photo_path = p_name and x.deleted_at is null and x.created_at >= m.joined_at)));
exception when others then return false;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('group-photos', 'group-photos', false, 5242880, array['image/jpeg']) on conflict (id) do nothing;
create policy group_photos_insert on storage.objects for insert to authenticated with check (bucket_id = 'group-photos' and public.msg_photo_add(name));
create policy group_photos_select on storage.objects for select to authenticated using (bucket_id = 'group-photos' and public.msg_photo_see(name));

-- ---------- Super Admin ----------
create function public.msg_super(p_fresh boolean) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_fresh then perform public.admin_require_fresh('settings'); else perform public.admin_require('settings'); end if;
  if not exists (select 1 from public.admin_members where user_id = auth.uid() and status = 'active' and role = 'super_admin') then raise exception 'Only a Super Admin can manage groups'; end if;
end $$;

-- Rules and a list of groups. No message content: moderators see only what members report.
create function public.admin_groups() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.msg_super(false);
  return jsonb_build_object('rules', (select to_jsonb(r) - 'id' from public.msg_group_rules r),
    'total', (select count(*) from public.msg_groups),
    'groups', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (select g.id, g.title, g.created_at, coalesce(p.full_name, 'Deleted account') as creator,
      g.suspended_at is not null as paused, g.suspend_reason as reason, g.closed_at is not null as closed,
      (select count(*) from public.msg_group_members m where m.group_id = g.id and m.status = 'active') as members,
      (select count(*) from public.msg_group_messages m where m.group_id = g.id) as messages
      from public.msg_groups g left join public.profiles p on p.id = g.created_by order by g.created_at desc limit 200) q), '[]'));
end $$;

create function public.admin_group_rules_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare old public.msg_group_rules; nw public.msg_group_rules; k text; rs text[];
begin
  perform public.msg_super(true);
  select * into old from public.msg_group_rules for update;
  for k in select jsonb_object_keys(p) loop
    if k not in ('open','max_groups','max_members','max_subadmins','max_message','per_minute','photos','always_approve','reasons','fee_pct','processing_paid_by','ad_share_pct') then raise exception 'Unknown setting %', k; end if;
  end loop;
  nw := jsonb_populate_record(old, p);
  select coalesce(array_agg(x order by o), '{}') into rs from (select trim(x) x, min(o) o from unnest(nw.reasons) with ordinality u(x, o) where trim(x) <> '' group by trim(x)) q;
  if not 'Other' = any (rs) then rs := rs || 'Other'::text; end if;
  if cardinality(rs) > 20 or exists (select 1 from unnest(rs) x where length(x) > 60) then raise exception 'Reasons: up to 20, 60 characters each'; end if;
  nw.reasons := rs; nw.updated_at := now();
  update public.msg_group_rules set open = nw.open, max_groups = nw.max_groups, max_members = nw.max_members, max_subadmins = nw.max_subadmins, max_message = nw.max_message, per_minute = nw.per_minute,
    photos = nw.photos, always_approve = nw.always_approve, reasons = nw.reasons, fee_pct = nw.fee_pct, processing_paid_by = nw.processing_paid_by, ad_share_pct = nw.ad_share_pct, updated_at = nw.updated_at;
  insert into public.admin_audit (admin_id, action, target_type, target_id, before, after, reason) values (auth.uid(), 'msg_group_rules.update', 'msg_group_rules', 'rules', to_jsonb(old), to_jsonb(nw), 'Group rules');
end $$;

create function public.admin_group_pause(p_id uuid, p_on boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare g public.msg_groups;
begin
  perform public.msg_super(true);
  if p_on and length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Add a reason'; end if;
  update public.msg_groups set suspended_at = case when p_on then now() end, suspend_reason = case when p_on then left(trim(p_reason), 300) end where id = p_id returning * into g;
  if not found then raise exception 'Group not found'; end if;
  perform public.notify_user(g.created_by, null, 'group_paused', case when p_on then 'MyAVSpace paused your group ' || g.title || ': ' || g.suspend_reason else 'Your group ' || g.title || ' is active again' end, '/messages/groups/' || p_id);
  insert into public.admin_audit (admin_id, action, target_type, target_id, reason) values (auth.uid(), case when p_on then 'msg_groups.pause' else 'msg_groups.resume' end, 'msg_groups', p_id::text, p_reason);
end $$;

revoke execute on function public.msg_ready(), public.msg_role(uuid), public.msg_may(uuid, text), public.msg_lock(uuid), public.msg_own_photo(uuid, text), public.msg_super(boolean),
  public.my_groups(), public.my_group(uuid), public.my_group_messages(uuid, bigint), public.msg_group_create(text, text, text), public.msg_group_save(uuid, jsonb), public.msg_group_invite(uuid, text),
  public.msg_group_preview(text), public.msg_group_join(text), public.msg_group_member(uuid, uuid, text, text, text), public.msg_group_post(uuid, text, text), public.msg_group_unpost(bigint),
  public.msg_group_me(uuid, text), public.msg_group_report(bigint, text), public.msg_photo_add(text), public.msg_photo_see(text),
  public.admin_groups(), public.admin_group_rules_save(jsonb), public.admin_group_pause(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.my_groups(), public.my_group(uuid), public.my_group_messages(uuid, bigint), public.msg_group_create(text, text, text), public.msg_group_save(uuid, jsonb),
  public.msg_group_invite(uuid, text), public.msg_group_preview(text), public.msg_group_join(text), public.msg_group_member(uuid, uuid, text, text, text), public.msg_group_post(uuid, text, text),
  public.msg_group_unpost(bigint), public.msg_group_me(uuid, text), public.msg_group_report(bigint, text), public.msg_photo_add(text), public.msg_photo_see(text),
  public.admin_groups(), public.admin_group_rules_save(jsonb), public.admin_group_pause(uuid, boolean, text) to authenticated;
