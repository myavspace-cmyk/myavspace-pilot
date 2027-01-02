-- AI moderator for message groups (owner direction, 2027-01-01). Applied to production 2027-01-01 (ET), switched off.
-- When it's on, a message is checked before the group sees it: clean ones post at once, questionable ones wait for the
-- creator or a sub admin. It never removes anyone. Two switches: msg_group_rules.ai_mod (Super Admin, ships FALSE) and
-- msg_groups.ai_mod (each creator, starts on). With the platform switch off, everything works exactly as before.
-- The database decides, not the app: a message starts as "checking", and only the service role (the edge function
-- moderate-group-message) or a group admin can post it, so calling the API directly doesn't skip the check.
-- If the checker is down, messages wait for a group admin; they are never posted unchecked.
-- Existing messages stay posted. Functions below that say "or replace" are the live ones with only the changes needed.
-- Rollback: supabase/rollback/20270102041920_message_group_moderator_rollback.sql
alter table public.msg_group_rules add column ai_mod boolean not null default false, add column ai_mod_plus boolean not null default false;
alter table public.msg_groups add column ai_mod boolean not null default true;
alter table public.msg_group_messages
  add column state text not null default 'posted' check (state in ('posted','checking','held','rejected','blocked')),
  add column held_why text[] not null default '{}', add column mod_tries int not null default 0, add column mod_at timestamptz,
  add column reviewed_by uuid references auth.users(id) on delete set null, add column reviewed_at timestamptz;
create index msg_group_messages_waiting_idx on public.msg_group_messages (group_id, id) where state in ('checking','held');
create index msg_group_messages_reviewed_by_idx on public.msg_group_messages (reviewed_by);

-- Is the AI check on for this group? Needs both the platform switch and the creator's own.
create function public.msg_mod_on(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.ai_mod from public.msg_group_rules r), false) and coalesce((select g.ai_mod from public.msg_groups g where g.id = p_group), false) $$;

-- Tells members there's something new: at most one unread alert per group, without the message text.
create function public.msg_notify(p_group uuid, p_author uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, kind, title, link)
  select m.user_id, 'group_message', 'New messages in ' || g.title, '/messages/groups/' || g.id
  from public.msg_group_members m join public.msg_groups g on g.id = m.group_id
  where m.group_id = p_group and m.status = 'active' and not m.muted and m.user_id is distinct from p_author
    and not exists (select 1 from public.notifications n where n.user_id = m.user_id and n.kind = 'group_message' and n.link = '/messages/groups/' || g.id and n.read_at is null);
end $$;

-- Posts a message that was waiting. It takes a new number and time, so it lands at the bottom of the chat and counts as
-- unread. If its author is no longer in the group it is turned down instead. False when the group is paused or closed.
create function public.msg_release(p_message bigint, p_by uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare x public.msg_group_messages;
begin
  select * into x from public.msg_group_messages where id = p_message;
  if not exists (select 1 from public.msg_groups g where g.id = x.group_id and g.closed_at is null and g.suspended_at is null) then return false; end if;
  if not exists (select 1 from public.msg_group_members m where m.group_id = x.group_id and m.user_id = x.author and m.status = 'active') then
    update public.msg_group_messages set state = 'rejected', reviewed_by = p_by, reviewed_at = now() where id = p_message; return true; end if;
  update public.msg_group_messages set id = default, state = 'posted', created_at = now(), reviewed_by = p_by, reviewed_at = now() where id = p_message;
  perform public.msg_notify(x.group_id, x.author);
  return true;
end $$;

create function public.msg_group_send(p_id uuid, p_body text, p_photo text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); b text := trim(coalesce(p_body, '')); ph text := nullif(p_photo, ''); v bigint; st text;
begin
  if public.msg_role(p_id) is null then raise exception 'Group not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('msg_group_post:' || auth.uid()::text, 0));
  if not public.msg_may(p_id, 'post') then raise exception 'You can''t text in this group'; end if;
  if b = '' and ph is null then raise exception 'Write a message first'; end if;
  if length(b) > r.max_message then raise exception 'Messages can be up to % characters', r.max_message; end if;
  if ph is not null and (not public.msg_may(p_id, 'photo') or not public.msg_own_photo(p_id, ph)) then raise exception 'You can''t add that photo here'; end if;
  if (select count(*) from public.msg_group_messages where author = auth.uid() and created_at > now() - interval '1 minute') >= r.per_minute then
    raise exception 'You''re sending messages too fast. Wait a minute.'; end if;
  st := case when public.msg_mod_on(p_id) then 'checking' else 'posted' end;
  insert into public.msg_group_messages (group_id, author, body, photo_path, state) values (p_id, auth.uid(), b, ph, st) returning id into v;
  if st = 'posted' then perform public.msg_notify(p_id, auth.uid()); end if;
  return jsonb_build_object('id', v, 'state', st);
end $$;

-- For app versions from before the moderator: same call, same answer.
create or replace function public.msg_group_post(p_id uuid, p_body text, p_photo text default null) returns bigint language sql security definer set search_path = '' as $$
  select (public.msg_group_send(p_id, p_body, p_photo) ->> 'id')::bigint $$;

-- Group admins: messages the AI held, and any that couldn't be checked within a minute.
create function public.my_group_review(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  if coalesce(public.msg_role(p_id), '') not in ('creator','admin') then return '[]'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
    select x.id, coalesce(nullif(trim(p.full_name), ''), 'Former member') as name, x.author = auth.uid() as mine, x.created_at as at, x.body, x.photo_path as photo,
      x.state = 'checking' as unchecked, x.held_why as why
    from public.msg_group_messages x left join public.profiles p on p.id = x.author
    where x.group_id = p_id and x.deleted_at is null and (x.state = 'held' or (x.state = 'checking' and x.created_at < now() - interval '1 minute')) order by x.id limit 50) q), '[]');
end $$;

-- Approve (post it) or turn down a waiting message. Nobody approves their own held message: another group admin does.
-- Their own message that was never checked (the checker was down) is fine, so a lone creator isn't stuck.
create function public.msg_group_review(p_message bigint, p_ok boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); x public.msg_group_messages; g public.msg_groups;
begin
  select * into x from public.msg_group_messages where id = p_message and deleted_at is null for update;
  if not found or coalesce(public.msg_role(x.group_id), '') not in ('creator','admin') then raise exception 'Message not found'; end if;
  if x.state = 'checking' and x.created_at > now() - interval '1 minute' then raise exception 'That message is still being checked'; end if;
  if x.state not in ('held','checking') then raise exception 'That message was already reviewed'; end if;
  if not p_ok then
    update public.msg_group_messages set state = 'rejected', reviewed_by = auth.uid(), reviewed_at = now() where id = p_message; return; end if;
  if x.state = 'held' and x.author = auth.uid() then raise exception 'Another group admin has to approve your own message'; end if;
  g := public.msg_lock(x.group_id);
  perform public.msg_release(p_message, auth.uid());
end $$;

-- ---------- the checker (edge function moderate-group-message, service role only) ----------
-- Hands over one waiting message, only for its own author, at most 3 tries. Null when there is nothing to check.
create function public.msg_mod_claim(p_message bigint, p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x public.msg_group_messages;
begin
  update public.msg_group_messages set mod_tries = mod_tries + 1, mod_at = now()
    where id = p_message and author = p_user and state = 'checking' and deleted_at is null and mod_tries < 3 and (mod_at is null or mod_at < now() - interval '20 seconds')
      and public.msg_mod_on(group_id) returning * into x;
  if not found then return null; end if;
  return (select jsonb_build_object('body', x.body, 'photo', x.photo_path, 'title', g.title, 'details', g.details, 'plus', (select r.ai_mod_plus from public.msg_group_rules r)) from public.msg_groups g where g.id = x.group_id);
end $$;

-- clean: post it. hold: wait for a group admin. block: nobody in the group sees it; an urgent ticket goes to MyAVSpace.
create function public.msg_mod_result(p_message bigint, p_verdict text, p_why text[]) returns text language plpgsql security definer set search_path = '' as $$
declare x public.msg_group_messages; t uuid; why text[];
begin
  if p_verdict not in ('clean','hold','block') then raise exception 'Unknown verdict'; end if;
  select * into x from public.msg_group_messages where id = p_message and state = 'checking' and deleted_at is null for update;
  if not found then return 'gone'; end if;
  select coalesce(array_agg(w), '{}') into why from unnest(p_why) w where w in ('harassment','hate','sexual','violence','self_harm','illegal','minors','spam','scam','off_topic');
  if p_verdict = 'clean' then
    if public.msg_release(p_message, null) then return 'posted'; end if;
    update public.msg_group_messages set state = 'held' where id = p_message; return 'held';
  end if;
  update public.msg_group_messages set state = case p_verdict when 'hold' then 'held' else 'blocked' end, held_why = why where id = p_message;
  if p_verdict = 'hold' then
    insert into public.notifications (user_id, kind, title, link)
    select m.user_id, 'group_review', 'A message needs review in ' || g.title, '/messages/groups/' || g.id || '/review'
    from public.msg_group_members m join public.msg_groups g on g.id = m.group_id
    where m.group_id = x.group_id and m.status = 'active' and m.role in ('creator','admin') and m.user_id is distinct from x.author
      and not exists (select 1 from public.notifications n where n.user_id = m.user_id and n.kind = 'group_review' and n.link = '/messages/groups/' || g.id || '/review' and n.read_at is null);
    return 'held';
  end if;
  insert into public.support_tickets (kind, subject, priority) values ('report', 'Blocked group message: possible child safety issue', 'urgent') returning id into t;
  insert into public.support_messages (ticket_id, by_admin, internal, body) values (t, true, true, 'The AI check blocked this before anyone in the group saw it. Group: ' || x.group_id || E'\nMessage ' || x.id
    || ' by account ' || coalesce(x.author::text, 'deleted') || case when x.photo_path is null then '' else E'\nIt has a photo: ' || x.photo_path end || E'\n\n' || x.body);
  insert into public.support_events (ticket_id, what) values (t, 'Opened by the group message check');
  perform public.notify_user(a.user_id, null, 'support_urgent', 'Urgent: a blocked group message needs your review', '/admin/support/' || t) from public.admin_members a where a.role = 'super_admin' and a.status = 'active';
  return 'blocked';
end $$;

create or replace function public.my_groups() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'color', g.color, 'photo', g.photo_path, 'role', m.role, 'status', m.status,
      'muted', m.muted, 'paused', g.suspended_at is not null, 'closed', g.closed_at is not null, 'at', coalesce(l.created_at, g.created_at),
      'unread', case when m.status = 'active' then (select count(*) from (select 1 from public.msg_group_messages x where x.group_id = g.id and x.id > m.last_read
         and x.state = 'posted' and x.deleted_at is null and x.created_at >= m.joined_at and x.author is distinct from auth.uid() limit 100) q) else 0 end)
      order by coalesce(l.created_at, g.created_at) desc)
    from public.msg_group_members m join public.msg_groups g on g.id = m.group_id
    left join lateral (select x.created_at from public.msg_group_messages x where x.group_id = g.id and x.state = 'posted' and m.status = 'active' order by x.id desc limit 1) l on true
    where m.user_id = auth.uid() and m.status in ('active','pending')), '[]');
end $$;

create or replace function public.my_group(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); me text := public.msg_role(p_id); adm boolean;
begin
  if me is null then return null; end if;
  adm := me in ('creator','admin');
  return (select jsonb_build_object('id', g.id, 'title', g.title, 'details', g.details, 'color', g.color, 'photo', g.photo_path, 'role', me,
      'join_mode', case when r.always_approve then 'approve' else g.join_mode end, 'always_approve', r.always_approve, 'post_mode', g.post_mode, 'photo_mode', g.photo_mode,
      'paused', g.suspended_at is not null, 'pause_reason', g.suspend_reason, 'closed', g.closed_at is not null, 'photos_allowed', r.photos,
      'may_post', public.msg_may(g.id, 'post'), 'may_photo', public.msg_may(g.id, 'photo'), 'max_message', r.max_message, 'max_members', r.max_members,
      'ai_mod', g.ai_mod, 'ai_available', r.ai_mod, 'to_review', case when adm then (select count(*) from public.msg_group_messages x where x.group_id = g.id and x.deleted_at is null
        and (x.state = 'held' or (x.state = 'checking' and x.created_at < now() - interval '1 minute'))) else 0 end,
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

-- Posted messages, plus the caller's own that haven't posted yet, so they can see where each one stands.
create or replace function public.my_group_messages(p_id uuid, p_before bigint default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  if public.msg_role(p_id) is null then raise exception 'Group not found'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
    select x.id, x.author, coalesce(nullif(trim(p.full_name), ''), 'Former member') as name, x.created_at as at, x.deleted_at is not null as deleted, x.author is not distinct from auth.uid() as mine, x.state, x.author = auth.uid() and 'self_harm' = any (x.held_why) as care,
      case when x.deleted_at is null then x.body else '' end as body, case when x.deleted_at is null and x.state <> 'blocked' then x.photo_path end as photo
    from public.msg_group_messages x join public.msg_group_members m on m.group_id = x.group_id and m.user_id = auth.uid()
    left join public.profiles p on p.id = x.author
    where x.group_id = p_id and (x.state = 'posted' or x.author = auth.uid()) and x.created_at >= m.joined_at and (p_before is null or x.id < p_before) order by x.id desc limit 50) q), '[]');
end $$;

create or replace function public.msg_group_save(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups := public.msg_lock(p_id); k text; ph text;
begin
  if public.msg_role(p_id) <> 'creator' then raise exception 'Only the group''s creator can change its settings'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('title','details','color','photo','join_mode','post_mode','photo_mode','ai_mod') then raise exception 'Unknown setting %', k; end if;
  end loop;
  if p ? 'title' and length(trim(coalesce(p ->> 'title', ''))) not between 2 and 60 then raise exception 'Group title: 2 to 60 characters'; end if;
  if length(trim(coalesce(p ->> 'details', ''))) > 1000 then raise exception 'Group details: 1,000 characters or fewer'; end if;
  ph := nullif(p ->> 'photo', '');
  if ph is not null and not public.msg_own_photo(p_id, ph) then raise exception 'Upload the photo again'; end if;
  update public.msg_groups set title = case when p ? 'title' then trim(p ->> 'title') else title end, details = case when p ? 'details' then trim(coalesce(p ->> 'details', '')) else details end,
    color = coalesce(p ->> 'color', color), photo_path = case when p ? 'photo' then ph else photo_path end,
    join_mode = coalesce(p ->> 'join_mode', join_mode), post_mode = coalesce(p ->> 'post_mode', post_mode), photo_mode = coalesce(p ->> 'photo_mode', photo_mode), ai_mod = coalesce((p ->> 'ai_mod')::boolean, ai_mod) where id = p_id;
end $$;

create or replace function public.msg_group_preview(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  return (select jsonb_build_object('id', g.id, 'title', g.title, 'details', g.details, 'color', g.color, 'approve', r.always_approve or g.join_mode = 'approve',
      'ai', public.msg_mod_on(g.id), 'members', (select count(*) from public.msg_group_members m where m.group_id = g.id and m.status = 'active'),
      'mine', (select m.status from public.msg_group_members m where m.group_id = g.id and m.user_id = auth.uid()))
    from public.msg_groups g where g.invite_token = p_token and g.invite_on and g.closed_at is null and g.suspended_at is null);
end $$;

create or replace function public.msg_group_unpost(p_message bigint) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); x public.msg_group_messages; me text;
begin
  select * into x from public.msg_group_messages where id = p_message;
  me := public.msg_role(x.group_id);
  if x.id is null or me is null or (x.state <> 'posted' and x.author is distinct from auth.uid()) then raise exception 'Message not found'; end if;
  if x.author is distinct from auth.uid() and (me = 'member' or (me = 'admin' and exists (select 1 from public.msg_group_members m
      where m.group_id = x.group_id and m.user_id = x.author and m.role = 'creator'))) then raise exception 'You can''t delete that message'; end if;
  update public.msg_group_messages set deleted_at = now(), deleted_by = auth.uid() where id = p_message and deleted_at is null;
end $$;

create or replace function public.msg_group_report(p_message bigint, p_why text) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); x record;
begin
  select m.*, g.title into x from public.msg_group_messages m join public.msg_groups g on g.id = m.group_id
    join public.msg_group_members me on me.group_id = g.id and me.user_id = auth.uid() and me.status = 'active' and m.created_at >= me.joined_at
    where m.id = p_message and m.state = 'posted' and m.deleted_at is null;
  if not found then raise exception 'Message not found'; end if;
  return public.support_create('report', 'Group message: ' || x.title, trim(coalesce(p_why, '')) || E'\n\nGroup: ' || x.group_id || E'\nMessage ' || x.id || ' by account ' || coalesce(x.author::text, 'deleted')
    || E'\n' || case when x.photo_path is null then '' else '[photo] ' end || x.body, null, null);
end $$;

-- A waiting photo is visible to its author and the group's admins only; a blocked one to nobody in the group.
create or replace function public.msg_photo_see(p_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/' then return false; end if;
  perform public.msg_ready();
  g := split_part(p_name, '/', 1)::uuid;
  return exists (select 1 from public.msg_group_members m where m.group_id = g and m.user_id = auth.uid() and m.status = 'active' and (
    exists (select 1 from public.msg_groups x where x.id = g and x.photo_path = p_name)
    or exists (select 1 from public.msg_group_messages x where x.group_id = g and x.photo_path = p_name and x.deleted_at is null and x.created_at >= m.joined_at
        and (x.state = 'posted' or (x.author = auth.uid() and x.state <> 'blocked') or (m.role in ('creator','admin') and x.state in ('held','checking'))))));
exception when others then return false;
end $$;

create or replace function public.admin_groups() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.msg_super(false);
  return jsonb_build_object('rules', (select to_jsonb(r) - 'id' from public.msg_group_rules r),
    'mod', jsonb_build_object('waiting', (select count(*) from public.msg_group_messages where state in ('held','checking') and deleted_at is null),
      'stuck', (select count(*) from public.msg_group_messages where state = 'checking' and deleted_at is null and created_at < now() - interval '1 minute'),
      'last', (select max(mod_at) from public.msg_group_messages where state <> 'checking')),
    'total', (select count(*) from public.msg_groups),
    'groups', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (select g.id, g.title, g.created_at, coalesce(p.full_name, 'Deleted account') as creator,
      g.suspended_at is not null as paused, g.suspend_reason as reason, g.closed_at is not null as closed,
      (select count(*) from public.msg_group_members m where m.group_id = g.id and m.status = 'active') as members,
      (select count(*) from public.msg_group_messages m where m.group_id = g.id) as messages
      from public.msg_groups g left join public.profiles p on p.id = g.created_by order by g.created_at desc limit 200) q), '[]'));
end $$;

create or replace function public.admin_group_rules_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare old public.msg_group_rules; nw public.msg_group_rules; k text; rs text[];
begin
  perform public.msg_super(true);
  select * into old from public.msg_group_rules for update;
  for k in select jsonb_object_keys(p) loop
    if k not in ('open','max_groups','max_members','max_subadmins','max_message','per_minute','photos','always_approve','reasons','fee_pct','processing_paid_by','ad_share_pct','ai_mod','ai_mod_plus') then raise exception 'Unknown setting %', k; end if;
  end loop;
  nw := jsonb_populate_record(old, p);
  select coalesce(array_agg(x order by o), '{}') into rs from (select trim(x) x, min(o) o from unnest(nw.reasons) with ordinality u(x, o) where trim(x) <> '' group by trim(x)) q;
  if not 'Other' = any (rs) then rs := rs || 'Other'::text; end if;
  if cardinality(rs) > 20 or exists (select 1 from unnest(rs) x where length(x) > 60) then raise exception 'Reasons: up to 20, 60 characters each'; end if;
  nw.reasons := rs; nw.updated_at := now();
  update public.msg_group_rules set open = nw.open, max_groups = nw.max_groups, max_members = nw.max_members, max_subadmins = nw.max_subadmins, max_message = nw.max_message, per_minute = nw.per_minute,
    photos = nw.photos, always_approve = nw.always_approve, reasons = nw.reasons, fee_pct = nw.fee_pct, processing_paid_by = nw.processing_paid_by, ad_share_pct = nw.ad_share_pct, updated_at = nw.updated_at, ai_mod = nw.ai_mod, ai_mod_plus = nw.ai_mod_plus
    where id;
  insert into public.admin_audit (admin_id, action, target_type, target_id, before, after, reason) values (auth.uid(), 'msg_group_rules.update', 'msg_group_rules', 'rules', to_jsonb(old), to_jsonb(nw), 'Group rules');
end $$;

revoke execute on function public.msg_mod_on(uuid), public.msg_notify(uuid, uuid), public.msg_release(bigint, uuid), public.msg_group_send(uuid, text, text), public.my_group_review(uuid),
  public.msg_group_review(bigint, boolean), public.msg_mod_claim(bigint, uuid), public.msg_mod_result(bigint, text, text[]) from public, anon, authenticated;
grant execute on function public.msg_group_send(uuid, text, text), public.my_group_review(uuid), public.msg_group_review(bigint, boolean) to authenticated;
grant execute on function public.msg_mod_claim(bigint, uuid), public.msg_mod_result(bigint, text, text[]) to service_role;
