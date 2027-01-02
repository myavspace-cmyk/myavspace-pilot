-- New look for group chats (owner direction, 2027-01-01): background, Mic reactions and replies. Applied to production 2027-01-02 (ET).
-- Adds two columns to groups, one to messages and one table. Existing groups get the plain background; existing messages
-- are unchanged. Reactions work only on posted messages the person can see, one per person per message.
-- Reactions are pictures of Mic, the MyAVSpace assistant: public/assistants/mic/<name>.webp.
-- No direct table access: everything goes through the functions. Every moderator rule stays as it was.
-- Rollback: supabase/rollback/20270102052547_message_group_look_rollback.sql
alter table public.msg_groups add column backdrop text not null default 'plain' check (backdrop in ('plain','group','sky','mint','sand','rose','night','photo')), add column backdrop_path text,
  add constraint msg_groups_backdrop_photo check (backdrop <> 'photo' or backdrop_path is not null);
alter table public.msg_group_messages add column reply_to bigint references public.msg_group_messages(id) on delete set null;
create index msg_group_messages_reply_idx on public.msg_group_messages (reply_to) where reply_to is not null;
create table public.msg_group_reactions (
  message_id bigint not null references public.msg_group_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('thumbs','love','laugh','yay','done','cool','heart','party','star','excited','wave','wink','giggle','sing','listen','idea','question','hmm','search','checklist','calendar','laptop','phone','gear','running','warning','shh','sleep','sad','angry')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index msg_group_reactions_user_idx on public.msg_group_reactions (user_id);
alter table public.msg_group_reactions enable row level security;
revoke all on public.msg_group_reactions from public, anon, authenticated;

-- A posted, undeleted message in this group, from after the caller joined.
create function public.msg_visible(p_group uuid, p_message bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.msg_group_messages x join public.msg_group_members m on m.group_id = x.group_id and m.user_id = auth.uid() and m.status = 'active'
    where x.id = p_message and x.group_id = p_group and x.state = 'posted' and x.deleted_at is null and x.created_at >= m.joined_at) $$;

-- Sets or changes your reaction; the same emoji again, or null, takes it off.
create function public.msg_group_react(p_message bigint, p_emoji text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g uuid;
begin
  select group_id into g from public.msg_group_messages where id = p_message;
  if g is null or not public.msg_visible(g, p_message) then raise exception 'Message not found'; end if;
  if exists (select 1 from public.msg_groups where id = g and (closed_at is not null or suspended_at is not null)) then raise exception 'This group is read-only right now'; end if;
  if p_emoji is null or exists (select 1 from public.msg_group_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji) then
    delete from public.msg_group_reactions where message_id = p_message and user_id = auth.uid(); return; end if;
  insert into public.msg_group_reactions (message_id, user_id, emoji) values (p_message, auth.uid(), p_emoji)
  on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
end $$;

-- Same as before, plus the message being replied to. Replaced, not overloaded, so calls without it still match.
drop function public.msg_group_send(uuid, text, text);
create function public.msg_group_send(p_id uuid, p_body text, p_photo text default null, p_reply bigint default null) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if p_reply is not null and not public.msg_visible(p_id, p_reply) then raise exception 'You can''t reply to that message anymore'; end if;
  st := case when public.msg_mod_on(p_id) then 'checking' else 'posted' end;
  insert into public.msg_group_messages (group_id, author, body, photo_path, state, reply_to) values (p_id, auth.uid(), b, ph, st, p_reply) returning id into v;
  if st = 'posted' then perform public.msg_notify(p_id, auth.uid()); end if;
  return jsonb_build_object('id', v, 'state', st);
end $$;

create or replace function public.my_group(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); me text := public.msg_role(p_id); adm boolean;
begin
  if me is null then return null; end if;
  adm := me in ('creator','admin');
  return (select jsonb_build_object('id', g.id, 'title', g.title, 'details', g.details, 'color', g.color, 'photo', g.photo_path, 'backdrop', g.backdrop, 'backdrop_photo', g.backdrop_path, 'role', me,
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

-- Adds each author's photo, the quoted message and reactions. A quote of something the reader can't see shows no content.
create or replace function public.my_group_messages(p_id uuid, p_before bigint default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready();
begin
  if public.msg_role(p_id) is null then raise exception 'Group not found'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.id) from (
    select x.id, x.author, coalesce(nullif(trim(p.full_name), ''), 'Former member') as name, x.created_at as at, x.deleted_at is not null as deleted, x.author is not distinct from auth.uid() as mine, p.avatar_path, p.avatar_pos,
      (select jsonb_build_object('id', y.id, 'gone', y.deleted_at is not null or y.created_at < m.joined_at, 'name', case when y.created_at >= m.joined_at then coalesce(nullif(trim(yp.full_name), ''), 'Former member') end,
          'body', case when y.deleted_at is null and y.created_at >= m.joined_at then left(y.body, 140) end, 'photo', y.photo_path is not null and y.deleted_at is null and y.created_at >= m.joined_at)
        from public.msg_group_messages y left join public.profiles yp on yp.id = y.author where y.id = x.reply_to) as reply,
      (select coalesce(jsonb_agg(jsonb_build_object('emoji', e.emoji, 'n', e.n, 'mine', e.mine) order by e.n desc, e.emoji), '[]')
        from (select r2.emoji, count(*) as n, bool_or(r2.user_id = auth.uid()) as mine from public.msg_group_reactions r2 where r2.message_id = x.id group by r2.emoji) e) as reactions,
      x.state, x.author = auth.uid() and 'self_harm' = any (x.held_why) as care,
      case when x.deleted_at is null then x.body else '' end as body, case when x.deleted_at is null and x.state <> 'blocked' then x.photo_path end as photo
    from public.msg_group_messages x join public.msg_group_members m on m.group_id = x.group_id and m.user_id = auth.uid()
    left join public.profiles p on p.id = x.author
    where x.group_id = p_id and (x.state = 'posted' or x.author = auth.uid()) and x.created_at >= m.joined_at and (p_before is null or x.id < p_before) order by x.id desc limit 50) q), '[]');
end $$;

create or replace function public.msg_group_save(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r public.msg_group_rules := public.msg_ready(); g public.msg_groups := public.msg_lock(p_id); k text; ph text; bp text;
begin
  if public.msg_role(p_id) <> 'creator' then raise exception 'Only the group''s creator can change its settings'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('title','details','color','photo','join_mode','post_mode','photo_mode','ai_mod','backdrop','backdrop_photo') then raise exception 'Unknown setting %', k; end if;
  end loop;
  if p ? 'title' and length(trim(coalesce(p ->> 'title', ''))) not between 2 and 60 then raise exception 'Group title: 2 to 60 characters'; end if;
  if length(trim(coalesce(p ->> 'details', ''))) > 1000 then raise exception 'Group details: 1,000 characters or fewer'; end if;
  ph := nullif(p ->> 'photo', '');
  if ph is not null and not public.msg_own_photo(p_id, ph) then raise exception 'Upload the photo again'; end if;
  bp := nullif(p ->> 'backdrop_photo', '');
  if bp is not null and not public.msg_own_photo(p_id, bp) then raise exception 'Upload the background picture again'; end if;
  update public.msg_groups set title = case when p ? 'title' then trim(p ->> 'title') else title end, details = case when p ? 'details' then trim(coalesce(p ->> 'details', '')) else details end,
    color = coalesce(p ->> 'color', color), photo_path = case when p ? 'photo' then ph else photo_path end,
    join_mode = coalesce(p ->> 'join_mode', join_mode), post_mode = coalesce(p ->> 'post_mode', post_mode), photo_mode = coalesce(p ->> 'photo_mode', photo_mode), ai_mod = coalesce((p ->> 'ai_mod')::boolean, ai_mod),
    backdrop_path = case when p ? 'backdrop_photo' then bp else backdrop_path end,
    backdrop = case when bp is not null then 'photo' when p ? 'backdrop_photo' and backdrop = 'photo' then 'plain' else coalesce(p ->> 'backdrop', backdrop) end where id = p_id;
end $$;

create or replace function public.msg_photo_see(p_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/' then return false; end if;
  perform public.msg_ready();
  g := split_part(p_name, '/', 1)::uuid;
  return exists (select 1 from public.msg_group_members m where m.group_id = g and m.user_id = auth.uid() and m.status = 'active' and (
    exists (select 1 from public.msg_groups x where x.id = g and (x.photo_path = p_name or x.backdrop_path = p_name))
    or exists (select 1 from public.msg_group_messages x where x.group_id = g and x.photo_path = p_name and x.deleted_at is null and x.created_at >= m.joined_at
        and (x.state = 'posted' or (x.author = auth.uid() and x.state <> 'blocked') or (m.role in ('creator','admin') and x.state in ('held','checking'))))));
exception when others then return false;
end $$;

revoke execute on function public.msg_visible(uuid, bigint), public.msg_group_react(bigint, text) from public, anon, authenticated;
grant execute on function public.msg_group_react(bigint, text) to authenticated;
revoke execute on function public.msg_group_send(uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.msg_group_send(uuid, text, text, bigint) to authenticated;
