-- Revert app and worker first. Export designs and assets before rollback.
-- Removing assets breaks image URLs in previously delivered emails. Retain the assets table and
-- email_studio_asset function if those images must remain available.
select cron.unschedule('mavs-email-studio-publish');
drop trigger if exists email_studio_record on public.email_design_settings;
create or replace function public.admin_email_design_save(p_scope text, p_version bigint, p_design jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.email_design_settings; k text; v jsonb;
begin
  perform public.admin_require_super(true);
  if p_scope is null or (p_scope <> 'global' and not exists
    (select 1 from public.email_types where key = p_scope and managed_by = 'app')) then
    raise exception 'Unknown email template';
  end if;
  if p_design is not null then
    if jsonb_typeof(p_design) <> 'object' or octet_length(p_design::text) > 6000 then raise exception 'Invalid design'; end if;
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
        'width','radius','logoSize','showName','logoUrl','bannerUrl','bannerAlt','footerNote']));
  end if;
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
create or replace function public.email_design_worker() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(scope, design), '{}'::jsonb)
    from public.email_design_settings where design is not null
$$;
drop function if exists public.admin_studio_test(text,jsonb);
drop function if exists public.email_studio_test_design(text);
drop function if exists public.admin_studio_upload(text,text,text);
drop function if exists public.email_studio_asset(uuid);
drop function if exists public.admin_studio_state();
drop function if exists public.email_studio_apply_due();
drop function if exists public.admin_studio_cancel(uuid);
drop function if exists public.admin_studio_publish(uuid);
drop function if exists public.admin_studio_save_draft(text,bigint,jsonb,timestamptz);
drop function if exists public.email_studio_record();
drop function if exists public.email_studio_clean_design(jsonb);
drop table if exists public.email_studio_tests, public.email_studio_assets, public.email_studio_drafts, public.email_studio_history;
