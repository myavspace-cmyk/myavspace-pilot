-- Email Studio. Apply after the email design migration. No email is sent by this migration.
create function public.email_studio_clean_design(p_design jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; b jsonb; ids text[] := '{}'; msgs int := 0; acts int := 0; typ text; u text;
begin
  if p_design is null or jsonb_typeof(p_design) is distinct from 'object' then raise exception 'Invalid design'; end if;
  if not (p_design ? 'preheader') then p_design := p_design || '{"preheader":""}'::jsonb; end if;
  if jsonb_typeof(p_design -> 'preheader') is distinct from 'string' or length(p_design ->> 'preheader') > 150 then raise exception 'Invalid preview text'; end if;
  if not (p_design ? 'blocks') then
    p_design := p_design || jsonb_build_object('blocks', jsonb_build_array(
      jsonb_build_object('id','message','type','message','title','','text','','url','','label','','alt',''),
      jsonb_build_object('id','action','type','action','title','','text','','url','','label','','alt','')));
  end if;
  if jsonb_typeof(p_design -> 'blocks') is distinct from 'array' or jsonb_array_length(p_design -> 'blocks') not between 2 and 12 then
    raise exception 'Invalid blocks'; end if;
  for b in select value from jsonb_array_elements(p_design -> 'blocks') loop
    if jsonb_typeof(b) is distinct from 'object' then raise exception 'Invalid block'; end if;
    typ := b ->> 'type';
    if coalesce(b ->> 'id','') !~ '^[a-zA-Z0-9_-]{1,64}$' or (b ->> 'id') = any(ids)
      or coalesce(typ,'') not in ('message','action','heading','text','image','divider','card','button') then raise exception 'Invalid block'; end if;
    ids := array_append(ids, b ->> 'id');
    if typ = 'message' then msgs := msgs + 1; end if;
    if typ = 'action' then acts := acts + 1; end if;
    for k in select unnest(array['title','text','url','label','alt']) loop
      if jsonb_typeof(b -> k) is distinct from 'string' then raise exception 'Invalid block text'; end if;
    end loop;
    if length(b ->> 'title') > 160 or length(b ->> 'text') > 1200 or length(b ->> 'url') > 1500
      or length(b ->> 'label') > 40 or length(b ->> 'alt') > 200 then raise exception 'Invalid block text'; end if;
    u := b ->> 'url';
    if u <> '' and not ((typ = 'image' and u ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^[:space:]<>"\\]*)?$')
      or (typ = 'button' and u ~ '^/[^/[:space:]\\][^[:space:]\\]*$')) then raise exception 'Invalid block URL'; end if;
    if typ = 'image' and (u = '' or b ->> 'alt' = '') then raise exception 'Images need a URL and description'; end if;
    if typ = 'button' and (u = '' or b ->> 'label' = '') then raise exception 'Buttons need a link and label'; end if;
    if (select count(*) from jsonb_object_keys(b)) <> 7 then raise exception 'Invalid block fields'; end if;
  end loop;
  if msgs <> 1 or acts <> 1 then raise exception 'Message and primary action must each appear once'; end if;
    if jsonb_typeof(p_design) <> 'object' or octet_length(p_design::text) > 30000 then raise exception 'Invalid design'; end if;
    for k in select unnest(array['background','surface','header','headerText','text','muted','button','footer']) loop
      if coalesce(p_design ->> k, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid color'; end if;
    end loop;
    if coalesce(p_design ->> 'font','') not in ('sans','serif') or coalesce(p_design ->> 'align','') not in ('left','center')
      or jsonb_typeof(p_design -> 'showName') is distinct from 'boolean' then raise exception 'Invalid appearance'; end if;
    for k in select unnest(array['width','radius','logoSize']) loop
      if coalesce(p_design ->> k,'') !~ '^[0-9]{1,3}$' then raise exception 'Invalid size'; end if;
    end loop;
    if (p_design ->> 'width')::int not between 480 and 720 or (p_design ->> 'radius')::int not between 0 and 24
      or (p_design ->> 'logoSize')::int not between 16 and 80 then raise exception 'Invalid size'; end if;
    for k in select unnest(array['logoUrl','bannerUrl']) loop
      v := p_design -> k;
      if jsonb_typeof(v) is distinct from 'string' or length(p_design ->> k) > 1500
        or (p_design ->> k <> '' and p_design ->> k !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^[:space:]<>"]*)?$') then
        raise exception 'Images require a public HTTPS URL';
      end if;
    end loop;
    if jsonb_typeof(p_design -> 'bannerAlt') is distinct from 'string' or length(p_design ->> 'bannerAlt') > 200
      or jsonb_typeof(p_design -> 'footerNote') is distinct from 'string' or length(p_design ->> 'footerNote') > 1000 then
      raise exception 'Invalid text';
    end if;
    -- Store only fields used by the renderer.
    p_design := (select jsonb_object_agg(key, value) from jsonb_each(p_design)
      where key = any(array['background','surface','header','headerText','text','muted','button','footer','font','align',
        'width','radius','logoSize','showName','logoUrl','bannerUrl','bannerAlt','footerNote','blocks','preheader']));
  return p_design;
end $$;
revoke all on function public.email_studio_clean_design(jsonb) from public, anon, authenticated;
create or replace function public.admin_email_design_save(p_scope text, p_version bigint, p_design jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.email_design_settings; k text; v jsonb;
begin
  perform public.admin_require_super(true);
  if p_scope is null or (p_scope <> 'global' and not exists
    (select 1 from public.email_types where key = p_scope and managed_by = 'app')) then
    raise exception 'Unknown email template';
  end if;
  if p_design is not null then p_design := public.email_studio_clean_design(p_design); end if;
  -- Serialize first saves as well as edits.
  perform pg_advisory_xact_lock(hashtextextended('email_design:' || p_scope, 0));
  select * into old from public.email_design_settings where scope = p_scope for update;
  if coalesce(old.version, 0) <> coalesce(p_version, -1) then raise exception 'Design changed. Reload and try again.'; end if;
  insert into public.email_design_settings(scope, design, version, updated_by)
    values (p_scope, p_design, 1, auth.uid())
    on conflict (scope) do update set design = excluded.design, version = public.email_design_settings.version + 1,
      updated_at = now(), updated_by = auth.uid();
  perform public.admin_audit_write('email_design_save', 'platform', p_scope,
    jsonb_build_object('version', coalesce(old.version, 0)),
    jsonb_build_object('version', coalesce(old.version, 0) + 1, 'reset', p_design is null), null);
end $$;

create table public.email_studio_history (
  scope text not null, version bigint not null, design jsonb, actor uuid, saved_at timestamptz not null default now(),
  primary key(scope, version)
);
create table public.email_studio_drafts (
  id uuid primary key default gen_random_uuid(), scope text not null, expected_version bigint not null,
  design jsonb not null, status text not null check(status in ('draft','scheduled','published','cancelled','conflict')),
  publish_at timestamptz, actor uuid not null, created_at timestamptz not null default now(), finished_at timestamptz
);
create unique index email_studio_one_schedule on public.email_studio_drafts(scope) where status = 'scheduled';
create table public.email_studio_assets (
  id uuid primary key default gen_random_uuid(), name text not null, mime text not null, bytes bytea not null,
  actor uuid not null, created_at timestamptz not null default now()
);
create table public.email_studio_tests (
  key text primary key, design jsonb not null, actor uuid not null, created_at timestamptz not null default now()
);
alter table public.email_studio_history enable row level security;
alter table public.email_studio_drafts enable row level security;
alter table public.email_studio_assets enable row level security;
alter table public.email_studio_tests enable row level security;
revoke all on public.email_studio_history, public.email_studio_drafts, public.email_studio_assets, public.email_studio_tests from public, anon, authenticated;
insert into public.email_studio_history(scope,version,design,actor,saved_at)
  select scope,version,design,updated_by,updated_at from public.email_design_settings;
create function public.email_studio_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.email_studio_history(scope,version,design,actor,saved_at)
    values(new.scope,new.version,new.design,new.updated_by,new.updated_at) on conflict do nothing;
  return new;
end $$;
revoke all on function public.email_studio_record() from public, anon, authenticated;
create trigger email_studio_record after insert or update on public.email_design_settings
  for each row execute function public.email_studio_record();

create function public.admin_studio_save_draft(p_scope text, p_version bigint, p_design jsonb, p_publish_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid; current_version bigint;
begin
  perform public.admin_require_super(true);
  if p_scope is null or (p_scope <> 'global' and not exists
    (select 1 from public.email_types where key = p_scope and managed_by = 'app')) then raise exception 'Unknown template'; end if;
  p_design := public.email_studio_clean_design(p_design);
  if p_publish_at is not null and (p_publish_at <= now() or p_publish_at > now() + interval '1 year') then raise exception 'Choose a future time within one year'; end if;
  perform pg_advisory_xact_lock(hashtextextended('email_design:' || p_scope, 0));
  select version into current_version from public.email_design_settings where scope = p_scope;
  if coalesce(current_version,0) <> coalesce(p_version,-1) then raise exception 'Design changed. Reload and try again.'; end if;
  if p_publish_at is not null and exists(select 1 from public.email_studio_drafts where scope = p_scope and status = 'scheduled') then
    raise exception 'Cancel the existing schedule first'; end if;
  insert into public.email_studio_drafts(scope,expected_version,design,status,publish_at,actor)
    values(p_scope,p_version,p_design,case when p_publish_at is null then 'draft' else 'scheduled' end,p_publish_at,auth.uid()) returning id into result;
  perform public.admin_audit_write('email_studio_draft','platform',p_scope,null,
    jsonb_build_object('id',result,'publish_at',p_publish_at),null);
  return result;
end $$;

create function public.admin_studio_publish(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.email_studio_drafts;
begin
  perform public.admin_require_super(true);
  select * into r from public.email_studio_drafts where id = p_id for update;
  if not found or r.status <> 'draft' then raise exception 'Draft not found'; end if;
  perform public.admin_email_design_save(r.scope,r.expected_version,r.design);
  update public.email_studio_drafts set status = 'published', finished_at = now() where id = p_id;
end $$;
create function public.admin_studio_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.email_studio_drafts;
begin
  perform public.admin_require_super(true);
  select * into r from public.email_studio_drafts where id = p_id for update;
  if not found or r.status not in ('draft','scheduled') then raise exception 'Draft or schedule not found'; end if;
  update public.email_studio_drafts set status = 'cancelled', finished_at = now() where id = p_id;
  perform public.admin_audit_write('email_studio_cancel','platform',r.scope,null,jsonb_build_object('id',p_id),null);
end $$;

-- Called by cron, before worker batches and when opening Studio. A newer version prevents an overwrite.
create function public.email_studio_apply_due() returns void
language plpgsql security definer set search_path = '' as $$
declare r public.email_studio_drafts; v bigint; d jsonb;
begin
  for r in select * from public.email_studio_drafts where status = 'scheduled' and publish_at <= now()
    order by publish_at for update skip locked loop
    perform pg_advisory_xact_lock(hashtextextended('email_design:' || r.scope, 0));
    select version into v from public.email_design_settings where scope = r.scope;
    if coalesce(v,0) <> r.expected_version then
      update public.email_studio_drafts set status = 'conflict', finished_at = now() where id = r.id;
    else
      d := public.email_studio_clean_design(r.design);
      insert into public.email_design_settings(scope,design,version,updated_by) values(r.scope,d,1,r.actor)
        on conflict(scope) do update set design = excluded.design, version = public.email_design_settings.version + 1,
          updated_by = excluded.updated_by, updated_at = now();
      update public.email_studio_drafts set status = 'published', finished_at = now() where id = r.id;
    end if;
    v := null;
  end loop;
end $$;
create or replace function public.email_design_worker() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.email_studio_apply_due();
  return coalesce((select jsonb_object_agg(scope,design) from public.email_design_settings where design is not null), '{}'::jsonb);
end $$;
create function public.admin_studio_state() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.admin_require_super(false);
  perform public.email_studio_apply_due();
  return jsonb_build_object(
    'designs',coalesce((select jsonb_object_agg(scope,design) from public.email_design_settings where design is not null),'{}'),
    'versions',coalesce((select jsonb_object_agg(scope,version) from public.email_design_settings),'{}'),
    'drafts',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from
      (select id,scope,expected_version,design,status,publish_at,created_at from public.email_studio_drafts order by created_at desc limit 80) x),'[]'),
    'history',coalesce((select jsonb_agg(to_jsonb(x) order by saved_at desc) from
      (select scope,version,design,saved_at from public.email_studio_history order by saved_at desc limit 100) x),'[]'),
    'assets',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from
      (select id,name,mime,created_at from public.email_studio_assets order by created_at desc limit 80) x),'[]'));
end $$;

create function public.admin_studio_upload(p_name text, p_mime text, p_base64 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b bytea; result uuid;
begin
  perform public.admin_require_super(true);
  if length(coalesce(p_base64,'')) > 699052 or length(coalesce(p_name,'')) not between 1 and 120 then raise exception 'Image must be 512 KB or smaller'; end if;
  b := decode(p_base64,'base64');
  if octet_length(b) not between 12 and 524288 or not coalesce(
    (p_mime = 'image/png' and substring(b from 1 for 8) = decode('89504e470d0a1a0a','hex')) or
    (p_mime = 'image/jpeg' and substring(b from 1 for 3) = decode('ffd8ff','hex')) or
    (p_mime = 'image/webp' and substring(b from 1 for 4) = decode('52494646','hex') and substring(b from 9 for 4) = decode('57454250','hex')),false)
    then raise exception 'Use a PNG, JPEG or WebP image'; end if;
  insert into public.email_studio_assets(name,mime,bytes,actor) values(p_name,p_mime,b,auth.uid()) returning id into result;
  perform public.admin_audit_write('email_studio_upload','platform',result::text,null,jsonb_build_object('mime',p_mime,'bytes',octet_length(b)),null);
  return result;
end $$;
-- Assets are intentionally public and immutable, so previously delivered emails keep working.
create function public.email_studio_asset(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mime',mime,'base64',encode(bytes,'base64')) from public.email_studio_assets where id = p_id
$$;

create function public.admin_studio_test(p_scope text, p_design jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text := 'studio-test:' || gen_random_uuid()::text; typ text; st text;
begin
  perform public.admin_require_super(true);
  typ := case when p_scope = 'global' then 'signup_admin' else p_scope end;
  if not exists(select 1 from public.email_types where key = typ and managed_by = 'app') then raise exception 'Unknown template'; end if;
  if (select count(*) from public.email_studio_tests where actor = auth.uid() and created_at > now() - interval '10 minutes') >= 5
    then raise exception 'Wait before sending another test'; end if;
  p_design := public.email_studio_clean_design(p_design);
  insert into public.email_studio_tests(key,design,actor) values(k,p_design,auth.uid());
  perform public.email_enqueue(typ,auth.uid(),k,jsonb_build_object('title','Sample MyAVSpace notification','link','/notifications'));
  select status into st from public.email_outbox where idem_key = k;
  if st is distinct from 'queued' then raise exception 'Test could not be queued. Check email settings and your account.'; end if;
  update public.email_outbox set next_attempt_at = now(), skip_reason = null where idem_key = k and skip_reason = 'Waiting for the daily summary';
  perform public.admin_audit_write('email_studio_test','platform',p_scope,null,jsonb_build_object('key',k),null);
end $$;
create function public.email_studio_test_design(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select design from public.email_studio_tests where key = p_key
$$;
revoke all on function public.email_studio_record(), public.email_studio_apply_due(),
  public.admin_studio_save_draft(text,bigint,jsonb,timestamptz), public.admin_studio_publish(uuid),
  public.admin_studio_cancel(uuid), public.admin_studio_state(), public.admin_studio_upload(text,text,text),
  public.email_studio_asset(uuid), public.admin_studio_test(text,jsonb), public.email_studio_test_design(text)
  from public, anon, authenticated;
grant execute on function public.admin_studio_save_draft(text,bigint,jsonb,timestamptz), public.admin_studio_publish(uuid),
  public.admin_studio_cancel(uuid), public.admin_studio_state(), public.admin_studio_upload(text,text,text),
  public.admin_studio_test(text,jsonb) to authenticated;
grant execute on function public.email_studio_asset(uuid) to anon, authenticated;
grant execute on function public.email_studio_test_design(text) to service_role;

-- Publish due designs even when the email queue is empty. Supabase pg_cron is used by the email subsystem.
select cron.schedule('mavs-email-studio-publish', '* * * * *', 'select public.email_studio_apply_due()');
