-- Phase 6 (Geovani, Dec 7): Feature Management and Content Management.
-- Feature switches are checked on the server (every page request) and in the database (new rows in each feature's tables),
-- and can only take access away: they never grant admin rights or skip any security check.
-- Rollback: supabase/rollback/20261207280000_features_content_rollback.sql

create table public.rollback_platform_p6 (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_platform_p6 enable row level security;
revoke all on public.rollback_platform_p6 from anon, authenticated;
insert into public.rollback_platform_p6 (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.proname in ('ad_serve');

-- 1. Feature switches.
create table public.feature_flags (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'), name text not null, description text,
  routes text[] not null default '{}',
  status text not null default 'on' check (status in ('on','beta','off')),      -- beta = test accounts and MyAVSpace staff only
  emergency_off boolean not null default false,
  categories text[] not null default '{}', plans text[] not null default '{}', markets text[] not null default '{}',
  rollout_pct int not null default 100 check (rollout_pct between 0 and 100),
  allow_users uuid[] not null default '{}', block_users uuid[] not null default '{}',
  starts_at timestamptz, ends_at timestamptz, off_message text,
  updated_at timestamptz not null default now(), updated_by uuid);
alter table public.feature_flags enable row level security;
revoke all on public.feature_flags from anon, authenticated;

insert into public.feature_flags (key, name, description, routes) values
  ('gigs','Gigs','Freelancer gig posts and applications',array['/gigs']),
  ('jobs','Jobs','Staff and contract job posts and applications',array['/jobs']),
  ('classes','Classes','Training classes and registrations',array['/classes']),
  ('bulletin','Bulletin','Industry news and company posts',array['/bulletin']),
  ('rentals','Rentals','Gear rental requests and offers',array['/rentals']),
  ('warehouse','Warehouse','Inventory, kits and gear prep',array['/warehouse']),
  ('find_av','Find AV Services','Planner requests to AV companies (B2B marketplace)',array['/find-av','/requests']),
  ('quiz','Skills quiz','Position quizzes, study guides and gear quizzes',array['/quiz']),
  ('evaluations','Paid evaluations','Hands-on evaluations by production companies',array['/evaluations']),
  ('suggestions','Suggest a Change','Member suggestions and votes',array['/suggest']),
  ('ads','Sponsored messages','Ads for free members',array[]::text[]);

insert into public.pilot_settings (key, value) values ('maintenance_mode', 'off'), ('maintenance_message', 'MyAVSpace is down for scheduled maintenance. Please check back soon.'),
  ('maintenance_until', '') on conflict (key) do nothing;

create or replace function public.feature_enabled(p_key text, p_user uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare f public.feature_flags; cat text; v_plan text; v_city text; v_payer uuid;
begin
  select * into f from public.feature_flags where key = p_key;
  if not found then return true; end if;
  if f.emergency_off then return false; end if;
  if p_user is not null and p_user = any(f.block_users) then return false; end if;
  if p_user is not null and p_user = any(f.allow_users) then return true; end if;   -- test accounts / individual access
  if f.status = 'off' then return false; end if;
  if (f.starts_at is not null and f.starts_at > now()) or (f.ends_at is not null and f.ends_at < now()) then return false; end if;
  if p_user is null then return f.status = 'on' and cardinality(f.categories) + cardinality(f.plans) + cardinality(f.markets) = 0 and f.rollout_pct = 100; end if;
  cat := public.account_category(p_user);
  if f.status = 'beta' then return cat = 'internal'; end if;
  if cardinality(f.categories) > 0 and not cat = any(f.categories) then return false; end if;
  if cardinality(f.plans) > 0 then
    v_payer := coalesce((select x.org_id from public.memberships x where x.user_id = p_user order by x.org_id limit 1), p_user);
    select sp.plan into v_plan from public.sandbox_plans sp where sp.payer = v_payer and sp.status in ('active','trial');
    if not coalesce(v_plan, 'none') = any(f.plans)
       and not exists (select 1 from public.membership_grants g where g.payer = v_payer and g.revoked_at is null and g.ends_on >= public.pilot_today() and g.plan_code = any(f.plans)) then
      return false; end if;
  end if;
  if cardinality(f.markets) > 0 then
    select lower(coalesce(p.city, '')) into v_city from public.profiles p where p.id = p_user;
    if not exists (select 1 from unnest(f.markets) m where v_city like '%' || lower(m) || '%') then return false; end if;
  end if;
  if f.rollout_pct < 100 and (('x' || substr(md5(p_user::text || ':' || f.key), 1, 7))::bit(28)::int % 100) >= f.rollout_pct then return false; end if;
  return true;
end $$;

-- Server check for each page: maintenance mode, then the feature that owns the path.
create or replace function public.feature_gate(p_path text) returns text language plpgsql stable security definer set search_path = '' as $$
declare k text; is_admin boolean := exists (select 1 from public.admin_members where user_id = auth.uid() and status = 'active');
begin
  if coalesce((select value from public.pilot_settings where key = 'maintenance_mode'), 'off') = 'on' and not is_admin then return 'maintenance'; end if;
  select f.key into k from public.feature_flags f, unnest(f.routes) r where p_path = r or p_path like r || '/%' order by length(r) desc limit 1;
  if k is not null and not public.feature_enabled(k, auth.uid()) then return 'off:' || k; end if;
  return 'ok';
end $$;

-- Feature keys that are off for the signed-in person (menus hide them).
create or replace function public.my_features_off() returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(key), '{}') from public.feature_flags where not public.feature_enabled(key, auth.uid()) $$;

create or replace function public.feature_info(p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', name, 'message', off_message) from public.feature_flags where key = p_key $$;

create or replace function public.maintenance_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', coalesce((select value from public.pilot_settings where key = 'maintenance_mode'), 'off') = 'on',
    'message', (select value from public.pilot_settings where key = 'maintenance_message'), 'until', nullif((select value from public.pilot_settings where key = 'maintenance_until'), '')) $$;

-- Database enforcement: new rows in a feature's tables are refused while it's off for that person.
create or replace function public.feature_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.feature_enabled(tg_argv[0], auth.uid()) then
    raise exception '% is turned off right now', coalesce((select name from public.feature_flags where key = tg_argv[0]), tg_argv[0]);
  end if;
  return new;
end $$;
do $$ declare r record; begin
  for r in select * from (values ('posts','bulletin'),('gigs','gigs'),('gig_applications','gigs'),('jobs','jobs'),('job_applications','jobs'),('classes','classes'),
      ('class_registrations','classes'),('rental_requests','rentals'),('quote_requests','find_av'),('suggestions','suggestions'),('suggestion_votes','suggestions'),
      ('quiz_sessions','quiz'),('evaluation_requests','evaluations')) t(tbl, k) loop
    if to_regclass('public.' || r.tbl) is not null then
      execute format('create trigger feature_guard before insert on public.%I for each row execute function public.feature_guard(%L)', r.tbl, r.k);
    end if;
  end loop;
end $$;

-- Sponsored messages follow their switch too.
do $$ declare d text; begin
  d := pg_get_functiondef('public.ad_serve(text)'::regprocedure);
  if position('if uid is null or not public.viewer_sees_ads(uid) then return null; end if;' in d) = 0 then raise exception 'ad_serve changed; review'; end if;
  d := replace(d, 'if uid is null or not public.viewer_sees_ads(uid) then return null; end if;',
    'if uid is null or not public.viewer_sees_ads(uid) or not public.feature_enabled(''ads'', uid) then return null; end if;');
  execute d;
end $$;

-- Admin: Settings permission.
create or replace function public.admin_features() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('settings');
  return jsonb_build_object('flags', coalesce((select jsonb_agg(to_jsonb(f) || jsonb_build_object(
      'allow', (select jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email)) from auth.users u where u.id = any(f.allow_users)),
      'block', (select jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email)) from auth.users u where u.id = any(f.block_users))) order by f.name) from public.feature_flags f), '[]'),
    'maintenance', public.maintenance_info());
end $$;

create or replace function public.admin_feature_save(p_key text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare allow uuid[]; block uuid[];
begin
  perform public.admin_require_fresh('settings');
  allow := array(select u.id from auth.users u where lower(u.email) in (select lower(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'allow_emails', '[]')) x where trim(x) <> ''));
  block := array(select u.id from auth.users u where lower(u.email) in (select lower(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'block_emails', '[]')) x where trim(x) <> ''));
  if (select count(*) from jsonb_array_elements_text(coalesce(p -> 'allow_emails', '[]')) x where trim(x) <> '') <> cardinality(allow)
     or (select count(*) from jsonb_array_elements_text(coalesce(p -> 'block_emails', '[]')) x where trim(x) <> '') <> cardinality(block) then
    raise exception 'One of the emails doesn''t match an account';
  end if;
  update public.feature_flags set status = coalesce(nullif(p ->> 'status', ''), status),
    categories = array(select jsonb_array_elements_text(coalesce(p -> 'categories', '[]'))),
    plans = array(select jsonb_array_elements_text(coalesce(p -> 'plans', '[]'))),
    markets = array(select trim(x) from jsonb_array_elements_text(coalesce(p -> 'markets', '[]')) x where trim(x) <> ''),
    rollout_pct = coalesce(nullif(p ->> 'rollout_pct', '')::int, 100), allow_users = allow, block_users = block,
    starts_at = nullif(p ->> 'starts_at', '')::timestamptz, ends_at = nullif(p ->> 'ends_at', '')::timestamptz,
    off_message = nullif(left(trim(coalesce(p ->> 'off_message', '')), 300), ''), updated_at = now(), updated_by = auth.uid()
  where key = p_key;
  if not found then raise exception 'Feature not found'; end if;
end $$;

-- Emergency switch: no fresh sign-in needed to turn a feature OFF fast; turning it back on does need one.
create or replace function public.admin_feature_emergency(p_key text, p_off boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_off, true) then perform public.admin_require('settings'); else perform public.admin_require_fresh('settings'); end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason'; end if;
  perform set_config('mavs.reason', p_reason, true);
  update public.feature_flags set emergency_off = coalesce(p_off, true), updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then raise exception 'Feature not found'; end if;
  perform public.security_alert('feature_emergency', auth.uid(), (select email from auth.users where id = auth.uid()),
    case when coalesce(p_off, true) then 'Emergency shutdown: ' else 'Emergency shutdown lifted: ' end || p_key || ' (' || p_reason || ')');
end $$;

create or replace function public.admin_maintenance(p_on boolean, p_message text, p_until text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_fresh('settings');
  perform set_config('mavs.reason', coalesce(p_message, ''), true);
  update public.pilot_settings set value = case when coalesce(p_on, false) then 'on' else 'off' end where key = 'maintenance_mode';
  update public.pilot_settings set value = coalesce(nullif(left(trim(coalesce(p_message, '')), 500), ''), value) where key = 'maintenance_message';
  update public.pilot_settings set value = left(coalesce(p_until, ''), 40) where key = 'maintenance_until';
end $$;

-- 2. Content Management.
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('announcement','banner','welcome','help','faq','onboarding','resource','page','legal_terms','legal_privacy','legal_guidelines','maintenance')),
  slug text check (slug ~ '^[a-z0-9-]{2,60}$'), title text not null, body text, link_url text check (link_url is null or link_url ~* '^(https://|/)'), link_label text,
  audience text[] not null default '{}', sort int not null default 0,
  status text not null default 'draft' check (status in ('draft','in_review','published','archived')),
  publish_at timestamptz, unpublish_at timestamptz, version int not null default 0, published_version int,
  submitted_by uuid, reviewed_by uuid, reviewed_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), updated_by uuid,
  unique (kind, slug));
create table public.content_versions (
  id bigserial primary key, item_id uuid not null references public.content_items(id) on delete cascade, version int not null,
  title text not null, body text, link_url text, link_label text, audience text[], created_by uuid, created_at timestamptz not null default now(),
  published_at timestamptz, approved_by uuid, unique (item_id, version));
alter table public.content_items enable row level security;
alter table public.content_versions enable row level security;
revoke all on public.content_items, public.content_versions from anon, authenticated;
revoke all on sequence public.content_versions_id_seq from anon, authenticated;

create or replace function public.content_is_legal(k text) returns boolean language sql immutable set search_path = '' as $$ select k like 'legal\_%' $$;

-- What members (or the public, for public kinds) see right now: the published version, inside its schedule.
create or replace function public.content_live(p_kinds text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cat text := case when auth.uid() is null then null else public.account_category(auth.uid()) end;
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'slug', i.slug, 'title', v.title, 'body', v.body, 'link_url', v.link_url, 'link_label', v.link_label,
      'updated', v.published_at) order by i.sort, v.published_at desc)
    from public.content_items i join public.content_versions v on v.item_id = i.id and v.version = i.published_version
    where i.kind = any(p_kinds) and i.status in ('published','in_review') and i.published_version is not null
      and (i.publish_at is null or i.publish_at <= now()) and (i.unpublish_at is null or i.unpublish_at > now())
      and (cardinality(coalesce(v.audience, '{}')) = 0 or cat = any(v.audience))
      and (auth.uid() is not null or i.kind in ('page','legal_terms','legal_privacy','legal_guidelines','maintenance'))), '[]');
end $$;

create or replace function public.admin_content() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('content');
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'slug', i.slug, 'title', i.title, 'status', i.status, 'version', i.version,
      'published_version', i.published_version, 'publish_at', i.publish_at, 'unpublish_at', i.unpublish_at, 'updated_at', i.updated_at,
      'live', i.published_version is not null and i.status in ('published','in_review') and (i.publish_at is null or i.publish_at <= now()) and (i.unpublish_at is null or i.unpublish_at > now()),
      'draft_ahead', i.version > coalesce(i.published_version, 0)) order by i.kind, i.sort, i.title) from public.content_items i), '[]');
end $$;

create or replace function public.admin_content_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('content');
  return (select to_jsonb(i) || jsonb_build_object('me', auth.uid(),
      'latest', (select to_jsonb(v) from public.content_versions v where v.item_id = i.id and v.version = i.version),
      'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'title', v.title, 'at', v.created_at, 'by', u.email, 'published_at', v.published_at,
          'approved_by', (select email from auth.users where id = v.approved_by)) order by v.version desc)
        from public.content_versions v left join auth.users u on u.id = v.created_by where v.item_id = i.id), '[]'),
      'submitted_by_email', (select email from auth.users where id = i.submitted_by),
      'latest_by', (select created_by from public.content_versions v where v.item_id = i.id and v.version = i.version))
    from public.content_items i where i.id = p_id);
end $$;

-- Saving always makes a new version (history is never overwritten). Published content stays live until the new version is published.
create or replace function public.admin_content_save(p_id uuid, p_kind text, p_slug text, p_title text, p_body text, p_link_url text, p_link_label text,
  p_audience text[], p_sort int, p_publish_at timestamptz, p_unpublish_at timestamptz) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; i public.content_items;
begin
  perform public.admin_require('content');
  if length(trim(coalesce(p_title, ''))) < 2 then raise exception 'Give it a title'; end if;
  if coalesce(trim(p_link_url), '') <> '' and p_link_url !~* '^(https://|/)' then raise exception 'Links must start with https:// or /'; end if;
  if p_unpublish_at is not null and p_publish_at is not null and p_unpublish_at <= p_publish_at then raise exception 'Unpublish time is before publish time'; end if;
  if v is null then
    insert into public.content_items (kind, slug, title, created_by) values (p_kind, nullif(lower(trim(coalesce(p_slug, ''))), ''), trim(p_title), auth.uid()) returning id into v;
  end if;
  select * into i from public.content_items where id = v for update;
  if not found then raise exception 'Content not found'; end if;
  if i.status = 'in_review' then raise exception 'This is waiting for review. Withdraw it from review before editing.'; end if;
  update public.content_items set slug = nullif(lower(trim(coalesce(p_slug, ''))), ''), title = trim(p_title), sort = coalesce(p_sort, sort),
    publish_at = p_publish_at, unpublish_at = p_unpublish_at, version = version + 1, updated_at = now(), updated_by = auth.uid(),
    status = case when status = 'archived' then 'draft' else status end where id = v;
  insert into public.content_versions (item_id, version, title, body, link_url, link_label, audience, created_by)
  values (v, i.version + 1, trim(p_title), p_body, nullif(trim(coalesce(p_link_url, '')), ''), nullif(trim(coalesce(p_link_label, '')), ''), coalesce(p_audience, '{}'), auth.uid());
  return v;
end $$;

-- Publish (or schedule via publish_at). Legal pages can't be published directly: they go to review and a second admin approves.
create or replace function public.admin_content_publish(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare i public.content_items;
begin
  perform public.admin_require_fresh('content');
  select * into i from public.content_items where id = p_id for update;
  if not found then raise exception 'Content not found'; end if;
  if i.version = 0 then raise exception 'Nothing to publish yet'; end if;
  if public.content_is_legal(i.kind) then
    if i.status = 'in_review' then raise exception 'Already waiting for review'; end if;
    update public.content_items set status = 'in_review', submitted_by = auth.uid(), updated_at = now() where id = p_id;
    perform public.security_alert('legal_review', auth.uid(), (select email from auth.users where id = auth.uid()), 'Legal page waiting for review: ' || i.title);
    return 'in_review';
  end if;
  update public.content_items set status = 'published', published_version = version, updated_at = now() where id = p_id;
  update public.content_versions set published_at = now() where item_id = p_id and version = i.version;
  return case when i.publish_at is not null and i.publish_at > now() then 'scheduled' else 'published' end;
end $$;

create or replace function public.admin_content_review(p_id uuid, p_approve boolean, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare i public.content_items;
begin
  perform public.admin_require_fresh('content');
  select * into i from public.content_items where id = p_id for update;
  if not found or i.status <> 'in_review' then raise exception 'Nothing waiting for review'; end if;
  if i.submitted_by = auth.uid() or exists (select 1 from public.content_versions v where v.item_id = p_id and v.version = i.version and v.created_by = auth.uid()) then
    raise exception 'A different administrator has to review legal changes';
  end if;
  perform set_config('mavs.reason', coalesce(p_note, ''), true);
  if coalesce(p_approve, false) then
    update public.content_items set status = 'published', published_version = version, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where id = p_id;
    update public.content_versions set published_at = now(), approved_by = auth.uid() where item_id = p_id and version = i.version;
    return 'published';
  end if;
  update public.content_items set status = case when i.published_version is null then 'draft' else 'published' end, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where id = p_id;
  return 'returned';
end $$;

create or replace function public.admin_content_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items;
begin
  perform public.admin_require('content');
  select * into i from public.content_items where id = p_id for update;
  if not found then raise exception 'Content not found'; end if;
  if p_status = 'archived' then update public.content_items set status = 'archived', updated_at = now() where id = p_id;
  elsif p_status = 'unpublish' then update public.content_items set status = 'draft', published_version = null, updated_at = now() where id = p_id;
  elsif p_status = 'withdraw' then
    if i.status <> 'in_review' then raise exception 'Not in review'; end if;
    update public.content_items set status = case when i.published_version is null then 'draft' else 'published' end, updated_at = now() where id = p_id;
  else raise exception 'Unknown change'; end if;
end $$;

-- Restore an old version as a new draft (history stays intact).
create or replace function public.admin_content_restore(p_id uuid, p_version int) returns void language plpgsql security definer set search_path = '' as $$
declare v public.content_versions; i public.content_items;
begin
  perform public.admin_require('content');
  select * into v from public.content_versions where item_id = p_id and version = p_version;
  if not found then raise exception 'Version not found'; end if;
  select * into i from public.content_items where id = p_id;
  perform public.admin_content_save(p_id, i.kind, i.slug, v.title, v.body, v.link_url, v.link_label, v.audience, i.sort, i.publish_at, i.unpublish_at);
end $$;

-- 3. Audit, grants.
do $$ declare t text; begin
  foreach t in array array['feature_flags','content_items'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_admin_change()', t);
  end loop;
end $$;
revoke execute on function public.feature_enabled(text,uuid), public.feature_guard(), public.content_is_legal(text) from public, anon, authenticated;
grant execute on function public.feature_gate(text), public.content_live(text[]), public.maintenance_info(), public.feature_info(text) to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['my_features_off()','admin_features()','admin_feature_save(text,jsonb)','admin_feature_emergency(text,boolean,text)','admin_maintenance(boolean,text,text)',
    'admin_content()','admin_content_get(uuid)','admin_content_save(uuid,text,text,text,text,text,text,text[],integer,timestamptz,timestamptz)','admin_content_publish(uuid)',
    'admin_content_review(uuid,boolean,text)','admin_content_status(uuid,text)','admin_content_restore(uuid,integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
