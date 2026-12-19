-- Phase 9: Support & Moderation and Marketplace moderation.
-- Members open help requests, report users/companies/listings, raise disputes and appeal decisions. Admins work a queue with
-- assignment, priority, status, member-visible replies and internal notes, and a history. Moderators can hide a gig, job, class,
-- bulletin post or Find AV Services listing: it disappears for everyone except the company that posted it and MyAVSpace admins,
-- the owner is told why and can appeal. Every hide and restore is recorded.

create table public.rollback_platform_p9 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p9 enable row level security;
revoke all on public.rollback_platform_p9 from anon, authenticated;
insert into public.rollback_platform_p9 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('open_gigs','list_classes','av_directory');

-- 1. Moderation columns and enforcement.
do $$ declare t text; begin
  foreach t in array array['gigs','jobs','classes','posts','orgs'] loop
    execute format('alter table public.%I add column moderated_at timestamptz, add column moderated_reason text, add column moderated_by uuid', t);
  end loop;
end $$;
create policy gigs_moderation on public.gigs as restrictive for select to authenticated using (moderated_at is null or public.is_member(labor_org) or public.is_pilot_admin());
create policy jobs_moderation on public.jobs as restrictive for select to authenticated using (moderated_at is null or public.is_member(org_id) or public.is_pilot_admin());
create policy classes_moderation on public.classes as restrictive for select to authenticated using (moderated_at is null or public.is_member(org_id) or public.is_pilot_admin());
create policy posts_moderation on public.posts as restrictive for select to authenticated using (moderated_at is null or author = (select auth.uid()) or public.is_member(org_id) or public.is_pilot_admin());

do $$ declare d text; begin
  d := pg_get_functiondef('public.open_gigs()'::regprocedure);
  d := replace(d, 'where auth.uid() is not null' || chr(10), 'where auth.uid() is not null and g.moderated_at is null' || chr(10));
  if position('g.moderated_at is null' in d) = 0 then raise exception 'could not patch open_gigs'; end if;
  execute d;
  d := pg_get_functiondef('public.list_classes()'::regprocedure);
  d := replace(d, 'where auth.uid() is not null and (c.status', 'where auth.uid() is not null and (c.moderated_at is null or public.is_member(c.org_id)) and (c.status');
  if position('c.moderated_at is null' in d) = 0 then raise exception 'could not patch list_classes'; end if;
  execute d;
  d := pg_get_functiondef('public.av_directory(text[],text,text)'::regprocedure);
  d := replace(d, 'where o.kind = ''production'' and o.listed', 'where o.kind = ''production'' and o.listed and o.moderated_at is null');
  if position('o.moderated_at is null' in d) = 0 then raise exception 'could not patch av_directory'; end if;
  execute d;
end $$;

create table public.moderation_actions (
  id bigserial primary key, target_type text not null, target_id uuid not null, action text not null check (action in ('hide','restore')),
  reason text not null, ticket_id uuid, by uuid, at timestamptz not null default now());
alter table public.moderation_actions enable row level security;
revoke all on public.moderation_actions from anon, authenticated;
revoke all on sequence public.moderation_actions_id_seq from anon, authenticated;

-- 2. Support tickets.
create sequence public.support_ticket_no start 1001;
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(), number bigint not null unique default nextval('public.support_ticket_no'),
  kind text not null check (kind in ('help','report','dispute','appeal','feedback')),
  subject text not null, requester uuid references auth.users(id) on delete set null,
  target_type text check (target_type in ('user','org','post','gig','job','class','other')), target_id uuid, target_label text,
  status text not null default 'open' check (status in ('open','in_progress','waiting_member','resolved','closed')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assignee uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), resolved_at timestamptz,
  last_member_at timestamptz not null default now(), last_admin_at timestamptz);
create table public.support_messages (
  id bigserial primary key, ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author uuid references auth.users(id) on delete set null, by_admin boolean not null default false, internal boolean not null default false,
  body text not null, created_at timestamptz not null default now());
create table public.support_events (
  id bigserial primary key, ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  by uuid, at timestamptz not null default now(), what text not null);
create index support_tickets_queue on public.support_tickets (status, priority, created_at);
create index support_messages_ticket on public.support_messages (ticket_id, created_at);
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_events enable row level security;
revoke all on public.support_tickets, public.support_messages, public.support_events from anon, authenticated;
revoke all on sequence public.support_ticket_no, public.support_messages_id_seq, public.support_events_id_seq from anon, authenticated;

-- What a report points at, named by the database (never by the member's own text).
create or replace function public.support_target_label(p_type text, p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select case p_type
    when 'user' then (select coalesce(nullif(full_name, ''), 'A member') from public.profiles where id = p_id)
    when 'org' then (select name from public.orgs where id = p_id)
    when 'post' then (select 'Bulletin post: ' || coalesce(nullif(title, ''), left(body, 60)) from public.posts where id = p_id)
    when 'gig' then (select 'Gig: ' || e.name || coalesce(' · ' || r.position, '') from public.gigs g join public.events e on e.id = g.event_id
                      left join public.staffing_requests r on r.id = g.request_id where g.id = p_id)
    when 'job' then (select 'Job: ' || title from public.jobs where id = p_id)
    when 'class' then (select 'Class: ' || title from public.classes where id = p_id)
  end $$;

create or replace function public.support_notify_member(p_ticket uuid, p_title text) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, link)
  select requester, 'support', p_title, '/support/' || id from public.support_tickets where id = p_ticket and requester is not null $$;

-- Member: open a request (help, report, dispute, appeal, feedback). Blocked or suspended members can still appeal.
create or replace function public.support_create(p_kind text, p_subject text, p_body text, p_target_type text, p_target_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; lbl text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('help','report','dispute','appeal','feedback') then raise exception 'Pick what this is about'; end if;
  if length(trim(coalesce(p_subject, ''))) < 3 then raise exception 'Add a short subject'; end if;
  if length(trim(coalesce(p_body, ''))) < 10 then raise exception 'Tell us a bit more (at least a sentence)'; end if;
  if (select count(*) from public.support_tickets where requester = auth.uid() and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You''ve opened 10 requests today. Add to an open one, or try again tomorrow.'; end if;
  if p_target_type is not null and p_target_type <> 'other' then
    if p_target_id is null then raise exception 'Missing what you''re reporting'; end if;
    lbl := public.support_target_label(p_target_type, p_target_id);
    if lbl is null then raise exception 'We couldn''t find that item'; end if;
    if p_target_type = 'user' and p_target_id = auth.uid() and p_kind = 'report' then raise exception 'You can''t report yourself'; end if;
  end if;
  insert into public.support_tickets (kind, subject, requester, target_type, target_id, target_label, priority)
  values (p_kind, left(trim(p_subject), 160), auth.uid(), nullif(p_target_type, ''), case when p_target_type = 'other' then null else p_target_id end, lbl,
          case when p_kind in ('report','appeal') then 'high' else 'normal' end)
  returning id into v;
  insert into public.support_messages (ticket_id, author, body) values (v, auth.uid(), left(trim(p_body), 8000));
  insert into public.support_events (ticket_id, by, what) values (v, auth.uid(), 'Opened');
  return v;
end $$;

create or replace function public.my_tickets() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'kind', t.kind, 'subject', t.subject, 'status', t.status, 'target_label', t.target_label,
      'updated_at', t.updated_at, 'unread', t.last_admin_at is not null and t.last_admin_at > t.last_member_at) order by t.updated_at desc), '[]')
  from public.support_tickets t where t.requester = auth.uid() $$;

create or replace function public.my_ticket(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'number', t.number, 'kind', t.kind, 'subject', t.subject, 'status', t.status, 'target_label', t.target_label, 'created_at', t.created_at,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('mine', not m.by_admin, 'body', m.body, 'at', m.created_at) order by m.created_at)
       from public.support_messages m where m.ticket_id = t.id and not m.internal), '[]'))
  from public.support_tickets t where t.id = p_id and t.requester = auth.uid() $$;

create or replace function public.support_reply(p_id uuid, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_id and requester = auth.uid() for update;
  if not found then raise exception 'Request not found'; end if;
  if t.status = 'closed' then raise exception 'This request is closed. Open a new one.'; end if;
  if length(trim(coalesce(p_body, ''))) < 2 then raise exception 'Write a reply'; end if;
  insert into public.support_messages (ticket_id, author, body) values (p_id, auth.uid(), left(trim(p_body), 8000));
  update public.support_tickets set status = case when status in ('waiting_member','resolved') then 'open' else status end,
    resolved_at = null, last_member_at = now(), updated_at = now() where id = p_id;
  insert into public.support_events (ticket_id, by, what) values (p_id, auth.uid(), case when t.status = 'resolved' then 'Member replied; reopened' else 'Member replied' end);
end $$;

create or replace function public.support_close(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.support_tickets set status = 'closed', updated_at = now(), last_member_at = now() where id = p_id and requester = auth.uid() and status <> 'closed';
  if not found then raise exception 'Request not found'; end if;
  insert into public.support_events (ticket_id, by, what) values (p_id, auth.uid(), 'Closed by member');
end $$;

-- Admin queue (Support or Moderation permission).
create or replace function public.admin_tickets() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['support','moderation']);
  return jsonb_build_object(
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'kind', t.kind, 'subject', t.subject, 'status', t.status, 'priority', t.priority,
        'target_type', t.target_type, 'target_label', t.target_label, 'created_at', t.created_at, 'updated_at', t.updated_at,
        'requester', coalesce(nullif(p.full_name, ''), u.email), 'assignee_id', t.assignee, 'assignee', (select email from auth.users where id = t.assignee),
        'waiting_on_us', t.status in ('open','in_progress') and (t.last_admin_at is null or t.last_member_at > t.last_admin_at))
      order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.created_at)
      from public.support_tickets t left join auth.users u on u.id = t.requester left join public.profiles p on p.id = t.requester), '[]'),
    'me', auth.uid());
end $$;

create or replace function public.admin_assignees() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['support','moderation']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id, 'email', u.email) order by u.email)
    from public.admin_members a join auth.users u on u.id = a.user_id
    where a.status = 'active' and (a.role = 'super_admin' or a.permissions && array['support','moderation'])), '[]');
end $$;

create or replace function public.admin_ticket_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require_any(array['support','moderation']);
  return (select to_jsonb(t) || jsonb_build_object(
      'requester_name', coalesce(nullif(p.full_name, ''), u.email), 'requester_email', u.email, 'requester_category', public.account_category(t.requester),
      'requester_tickets', (select count(*) from public.support_tickets x where x.requester = t.requester),
      'target_hidden', case t.target_type when 'gig' then (select moderated_at from public.gigs where id = t.target_id) when 'job' then (select moderated_at from public.jobs where id = t.target_id)
          when 'class' then (select moderated_at from public.classes where id = t.target_id) when 'post' then (select moderated_at from public.posts where id = t.target_id)
          when 'org' then (select moderated_at from public.orgs where id = t.target_id) end,
      'target_email', case when t.target_type = 'user' then (select email from auth.users where id = t.target_id) end,
      'reports_on_target', case when t.target_id is not null then (select count(*) from public.support_tickets x where x.target_id = t.target_id and x.kind = 'report') end,
      'messages', coalesce((select jsonb_agg(jsonb_build_object('by_admin', m.by_admin, 'internal', m.internal, 'body', m.body, 'at', m.created_at,
          'author', coalesce(nullif(ap.full_name, ''), au.email)) order by m.created_at)
        from public.support_messages m left join auth.users au on au.id = m.author left join public.profiles ap on ap.id = m.author where m.ticket_id = t.id), '[]'),
      'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'what', e.what, 'by', (select email from auth.users where id = e.by)) order by e.at)
        from public.support_events e where e.ticket_id = t.id), '[]'))
    from public.support_tickets t left join auth.users u on u.id = t.requester left join public.profiles p on p.id = t.requester where t.id = p_id);
end $$;

create or replace function public.admin_ticket_update(p_id uuid, p_status text, p_priority text, p_assignee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets; changes text[] := '{}';
begin
  perform public.admin_require_any(array['support','moderation']);
  select * into t from public.support_tickets where id = p_id for update;
  if not found then raise exception 'Ticket not found'; end if;
  if p_assignee is not null and not exists (select 1 from public.admin_members a where a.user_id = p_assignee and a.status = 'active'
       and (a.role = 'super_admin' or a.permissions && array['support','moderation'])) then raise exception 'Assign it to a support or moderation admin'; end if;
  if p_status is distinct from t.status then changes := changes || ('Status: ' || replace(p_status, '_', ' ')); end if;
  if p_priority is distinct from t.priority then changes := changes || ('Priority: ' || p_priority); end if;
  if p_assignee is distinct from t.assignee then changes := changes || ('Assigned to ' || coalesce((select email from auth.users where id = p_assignee), 'nobody')); end if;
  if cardinality(changes) = 0 then return; end if;
  update public.support_tickets set status = p_status, priority = p_priority, assignee = p_assignee, updated_at = now(),
    resolved_at = case when p_status in ('resolved','closed') then coalesce(resolved_at, now()) else null end where id = p_id;
  insert into public.support_events (ticket_id, by, what) values (p_id, auth.uid(), array_to_string(changes, '; '));
  if p_status = 'resolved' and t.status <> 'resolved' then perform public.support_notify_member(p_id, 'Your request #' || t.number || ' was resolved'); end if;
end $$;

create or replace function public.admin_ticket_reply(p_id uuid, p_body text, p_internal boolean, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  perform public.admin_require_any(array['support','moderation']);
  select * into t from public.support_tickets where id = p_id for update;
  if not found then raise exception 'Ticket not found'; end if;
  if length(trim(coalesce(p_body, ''))) < 2 then raise exception 'Write something'; end if;
  insert into public.support_messages (ticket_id, author, by_admin, internal, body) values (p_id, auth.uid(), true, coalesce(p_internal, false), left(trim(p_body), 8000));
  if coalesce(p_internal, false) then
    update public.support_tickets set updated_at = now(), assignee = coalesce(assignee, auth.uid()) where id = p_id;
    insert into public.support_events (ticket_id, by, what) values (p_id, auth.uid(), 'Internal note');
  else
    update public.support_tickets set status = coalesce(nullif(p_status, ''), 'waiting_member'), last_admin_at = now(), updated_at = now(),
      assignee = coalesce(assignee, auth.uid()),
      resolved_at = case when coalesce(nullif(p_status, ''), 'waiting_member') in ('resolved','closed') then now() else null end where id = p_id;
    insert into public.support_events (ticket_id, by, what) values (p_id, auth.uid(), 'Replied to member' || coalesce('; status: ' || replace(nullif(p_status, ''), '_', ' '), ''));
    perform public.support_notify_member(p_id, 'MyAVSpace replied to your request #' || t.number);
  end if;
end $$;

-- 3. Marketplace moderation (Moderation permission).
create or replace function public.admin_listings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('moderation');
  return coalesce((select jsonb_agg(x order by (x ->> 'reports')::int desc, x ->> 'created_at' desc) from (
    select jsonb_build_object('type', 'gig', 'id', g.id, 'title', e.name || coalesce(' · ' || r.position, ''), 'owner', o.name, 'status', g.status, 'created_at', g.created_at,
      'hidden_at', g.moderated_at, 'hidden_reason', g.moderated_reason, 'reports', (select count(*) from public.support_tickets t where t.target_id = g.id and t.kind = 'report' and t.status not in ('resolved','closed'))) x
      from public.gigs g join public.events e on e.id = g.event_id join public.orgs o on o.id = g.labor_org left join public.staffing_requests r on r.id = g.request_id
    union all select jsonb_build_object('type', 'job', 'id', j.id, 'title', j.title, 'owner', o.name, 'status', j.status, 'created_at', j.created_at,
      'hidden_at', j.moderated_at, 'hidden_reason', j.moderated_reason, 'reports', (select count(*) from public.support_tickets t where t.target_id = j.id and t.kind = 'report' and t.status not in ('resolved','closed')))
      from public.jobs j join public.orgs o on o.id = j.org_id
    union all select jsonb_build_object('type', 'class', 'id', c.id, 'title', c.title, 'owner', o.name, 'status', c.status, 'created_at', c.created_at,
      'hidden_at', c.moderated_at, 'hidden_reason', c.moderated_reason, 'reports', (select count(*) from public.support_tickets t where t.target_id = c.id and t.kind = 'report' and t.status not in ('resolved','closed')))
      from public.classes c join public.orgs o on o.id = c.org_id
    union all select jsonb_build_object('type', 'post', 'id', p.id, 'title', coalesce(nullif(p.title, ''), left(p.body, 80)), 'owner', coalesce(o.name, pr.full_name), 'status', case when p.removed_at is null then 'live' else 'removed by poster' end,
      'created_at', p.created_at, 'hidden_at', p.moderated_at, 'hidden_reason', p.moderated_reason,
      'reports', (select count(*) from public.support_tickets t where t.target_id = p.id and t.kind = 'report' and t.status not in ('resolved','closed')))
      from public.posts p left join public.orgs o on o.id = p.org_id left join public.profiles pr on pr.id = p.author
    union all select jsonb_build_object('type', 'org', 'id', o.id, 'title', o.name || ' (Find AV Services listing)', 'owner', o.name, 'status', case when o.listed then 'listed' else 'not listed' end,
      'created_at', o.created_at, 'hidden_at', o.moderated_at, 'hidden_reason', o.moderated_reason,
      'reports', (select count(*) from public.support_tickets t where t.target_id = o.id and t.kind = 'report' and t.status not in ('resolved','closed')))
      from public.orgs o where o.kind = 'production') q), '[]');
end $$;

create or replace function public.admin_moderate(p_type text, p_id uuid, p_hide boolean, p_reason text, p_ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare owner_users uuid[]; lbl text; tbl text;
begin
  perform public.admin_require('moderation');
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason the owner will see'; end if;
  tbl := case p_type when 'gig' then 'gigs' when 'job' then 'jobs' when 'class' then 'classes' when 'post' then 'posts' when 'org' then 'orgs' end;
  if tbl is null then raise exception 'That can''t be hidden here'; end if;
  lbl := public.support_target_label(p_type, p_id);
  if lbl is null then raise exception 'Listing not found'; end if;
  perform set_config('mavs.reason', p_reason, true);
  execute format('update public.%I set moderated_at = %s, moderated_reason = $1, moderated_by = auth.uid() where id = $2', tbl,
    case when p_hide then 'coalesce(moderated_at, now())' else 'null' end) using case when p_hide then left(trim(p_reason), 300) else null end, p_id;
  insert into public.moderation_actions (target_type, target_id, action, reason, ticket_id, by) values (p_type, p_id, case when p_hide then 'hide' else 'restore' end, left(trim(p_reason), 300), p_ticket, auth.uid());
  owner_users := case p_type
    when 'gig' then array(select created_by from public.gigs where id = p_id)
    when 'job' then array(select created_by from public.jobs where id = p_id)
    when 'class' then array(select created_by from public.classes where id = p_id)
    when 'post' then array(select author from public.posts where id = p_id)
    when 'org' then array(select m.user_id from public.memberships m where m.org_id = p_id and m.role = 'admin') end;
  insert into public.notifications (user_id, kind, title, link)
  select u, 'moderation', case when p_hide then 'MyAVSpace hid ' || lbl || ': ' || left(trim(p_reason), 120) else 'MyAVSpace restored ' || lbl end,
    case when p_hide then '/support/new?kind=appeal&type=' || p_type || '&id=' || p_id else null end
  from unnest(owner_users) u where u is not null;
  if p_ticket is not null then
    insert into public.support_events (ticket_id, by, what) values (p_ticket, auth.uid(), case when p_hide then 'Hid ' else 'Restored ' end || lbl || ': ' || left(trim(p_reason), 200));
    update public.support_tickets set updated_at = now() where id = p_ticket;
  end if;
end $$;

do $$ declare t text; begin
  foreach t in array array['moderation_actions'] loop  -- ticket history lives in support_events
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;

revoke execute on function public.support_target_label(text,uuid), public.support_notify_member(uuid,text) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['support_create(text,text,text,text,uuid)','my_tickets()','my_ticket(uuid)','support_reply(uuid,text)','support_close(uuid)',
    'admin_tickets()','admin_assignees()','admin_ticket_get(uuid)','admin_ticket_update(uuid,text,text,uuid)','admin_ticket_reply(uuid,text,boolean,text)',
    'admin_listings()','admin_moderate(text,uuid,boolean,text,uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
