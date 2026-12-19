-- Company branding (owner request 2026-12-15), D4 revision 3 (MAVS-V1-D4-REMEDIATION-002; design approved in #12 after
-- 7865052055: decoded RGBA pixels, PNG-only uploads for V1, at most 256 x 256).
-- EXECUTABLE DRAFT, NOT APPLIED, NOT YET EXECUTED ANYWHERE; needs separate database approval and runtime evidence.
-- Apply with: psql -v ON_ERROR_STOP=1 -f <this file>  (one transaction).
--
-- One branding row per company: brand colour, slogan and logo. Members of that company can read it; only that
-- company's admins can change it. No Supabase Storage is used, and the database never holds an image FILE:
--  * the logo is stored as decoded 8-bit RGBA pixels with their width and height. A check constraint (NULL-safe)
--    requires 1-256 pixels a side and exactly width x height x 4 bytes, or no logo at all. Any byte string that
--    passes is a complete, valid image: there is nothing compressed, no checksum, no metadata and no trailing data to
--    validate, so a direct API call can publish nothing the app would refuse. The app decodes uploads (PNG only) and
--    serves a clean PNG it builds from these pixels.
--  * every read goes through get_org_branding / get_org_logo, which check, on each call, that branding is switched on
--    in the database and that the caller is a member now. No signed URLs: after a switch-off or a departure the next
--    request gets nothing;
--  * every save is one locked row update with a version check; each logo version number is used once;
--  * clients (anon, authenticated, service_role) get no table privileges at all; only these functions.
-- Branding stays OFF after this migration (database switch below, and the company_branding app switch). Turning it on
-- in the database is a separate approved statement:
--   update public.org_branding_switch set enabled = true, changed_at = now() where only_row;
-- Re-applying after company-branding.rollback-draft.sql is supported: kept tables and data are reused, the switch
-- stays off.
begin;
do $pre$
declare
  v_cols  text := 'org_id:uuid,primary_color:text,slogan:text,logo_rgba:bytea,logo_width:integer,logo_height:integer,logo_version:bigint,version:bigint,updated_by:uuid,updated_at:timestamp with time zone';
  v_scols text := 'only_row:boolean,enabled:boolean,changed_at:timestamp with time zone';
  shape   text := 'select string_agg(attname || '':'' || format_type(atttypid, atttypmod), '','' order by attnum) from pg_attribute where attrelid = $1 and attnum > 0 and not attisdropped';
  v_b text; v_s text;
begin
  if to_regprocedure('public.is_member(uuid)') is null or to_regprocedure('public.is_org_admin(uuid)') is null
    then raise exception 'PREFLIGHT: is_member / is_org_admin missing'; end if;
  if (select prosecdef from pg_proc where oid = 'public.is_member(uuid)'::regprocedure) is not true
     or (select prosecdef from pg_proc where oid = 'public.is_org_admin(uuid)'::regprocedure) is not true
    then raise exception 'PREFLIGHT: is_member / is_org_admin are expected to be security definer'; end if;
  -- Earlier revisions must never have been applied: revision 1 (Storage bucket) or revision 2 (encoded files).
  if exists (select 1 from storage.buckets where id = 'org-logos')
     or exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'org_logos_%')
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_org_branding', 'org_logo_check')
                and oid <> coalesce(to_regprocedure('public.set_org_branding(uuid,bigint,text,text,bytea,integer,integer,boolean)')::oid, 0::oid))
    then raise exception 'PREFLIGHT: D4 revision 1 or 2 objects exist (org-logos bucket, policies, or an older branding function); review before applying'; end if;
  if to_regclass('public.org_branding') is null and to_regclass('public.org_branding_switch') is null then
    null;                                                        -- fresh
  else
    if to_regclass('public.org_branding') is not null then execute shape into v_b using to_regclass('public.org_branding'); end if;
    if to_regclass('public.org_branding_switch') is not null then execute shape into v_s using to_regclass('public.org_branding_switch'); end if;
    if obj_description(to_regclass('public.org_branding'), 'pg_class') is distinct from 'mavs:d4:rev3'
       or obj_description(to_regclass('public.org_branding_switch'), 'pg_class') is distinct from 'mavs:d4:rev3'
       or v_b is distinct from v_cols or v_s is distinct from v_scols
      then raise exception 'PREFLIGHT: org_branding / org_branding_switch exist but are not the D4 revision 3 tables'; end if;
    if to_regprocedure('public.set_org_branding(uuid,bigint,text,text,bytea,integer,integer,boolean)') is not null
       or to_regprocedure('public.get_org_branding(uuid)') is not null or to_regprocedure('public.get_org_logo(uuid,bigint)') is not null
       or to_regprocedure('public.org_branding_on()') is not null or to_regprocedure('public.org_branding_available()') is not null
      then raise exception 'PREFLIGHT: already applied'; end if;
    -- Otherwise: rolled back earlier. Tables and data are kept; the functions and grants are restored below.
  end if;
end $pre$;

create table if not exists public.org_branding (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  primary_color text check (primary_color is null or primary_color ~ '^#[0-9a-f]{6}$'),
  slogan text check (slogan is null or (length(slogan) between 1 and 80 and slogan !~ '[<>\r\n]')),
  logo_rgba bytea,                                                    -- 8-bit RGBA, row by row, top to bottom
  logo_width integer,
  logo_height integer,
  logo_version bigint not null default 0 check (logo_version >= 0),   -- +1 on every logo change; never reused
  version bigint not null default 0 check (version >= 0),             -- +1 on every save (stale saves are refused)
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  -- No logo (all three NULL) or a complete one. coalesce(..., false): a CHECK that evaluates to NULL would pass, so
  -- every partial or out-of-range combination is made to evaluate to false.
  constraint org_branding_logo_pixels check (coalesce(
    (logo_rgba is null and logo_width is null and logo_height is null)
    or (logo_rgba is not null and logo_width is not null and logo_height is not null
        and logo_width between 1 and 256 and logo_height between 1 and 256
        and octet_length(logo_rgba) = logo_width::bigint * logo_height * 4), false)));
comment on table public.org_branding is 'mavs:d4:rev3';
-- One row: branding is off in the database until a separately approved update turns it on.
create table if not exists public.org_branding_switch (
  only_row boolean primary key default true check (only_row),
  enabled boolean not null default false,
  changed_at timestamptz not null default now());
comment on table public.org_branding_switch is 'mavs:d4:rev3';
insert into public.org_branding_switch (only_row, enabled) values (true, false) on conflict (only_row) do nothing;

-- No direct access for any client role (no grants, RLS on with no policies); everything goes through the functions.
alter table public.org_branding enable row level security;
alter table public.org_branding_switch enable row level security;
revoke all on public.org_branding, public.org_branding_switch from public, anon, authenticated, service_role;

create or replace function public.org_branding_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.enabled from public.org_branding_switch s where s.only_row), false);
$$;
create or replace function public.org_branding_available() returns boolean
language sql stable security definer set search_path = '' as $$ select public.org_branding_on(); $$;

-- Branding settings for one company: members only, only while branding is on. No pixels here.
create or replace function public.get_org_branding(p_org uuid)
returns table (org_id uuid, primary_color text, slogan text, has_logo boolean, logo_version bigint, version bigint)
language sql stable security definer set search_path = '' as $$
  select b.org_id, b.primary_color, b.slogan, b.logo_rgba is not null, b.logo_version, b.version
  from public.org_branding b
  where b.org_id = p_org and public.org_branding_on() and public.is_member(p_org);
$$;

-- The logo pixels: members only, only while branding is on, checked on every request. If the caller already has the
-- current version (p_known_version), the pixels are left out.
create or replace function public.get_org_logo(p_org uuid, p_known_version bigint default null)
returns table (logo_rgba bytea, logo_width integer, logo_height integer, logo_version bigint)
language sql stable security definer set search_path = '' as $$
  select case when b.logo_version = p_known_version then null else b.logo_rgba end, b.logo_width, b.logo_height, b.logo_version
  from public.org_branding b
  where b.org_id = p_org and b.logo_rgba is not null and public.org_branding_on() and public.is_member(p_org);
$$;

-- Admin-only save. A logo is given only as decoded pixels plus their size (the app decodes uploads); there is no
-- parameter for an image file. Serialised per company: the row is locked, rights and the switch are re-checked under
-- the lock, and a save made from an out-of-date page (p_expected_version) is refused. Returns the new version.
create or replace function public.set_org_branding(p_org uuid, p_expected_version bigint, p_color text, p_slogan text,
                                                   p_logo_rgba bytea default null, p_logo_width integer default null,
                                                   p_logo_height integer default null, p_clear_logo boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_color text := lower(nullif(trim(coalesce(p_color, '')), ''));
  v_slogan text := nullif(regexp_replace(trim(coalesce(p_slogan, '')), '\s+', ' ', 'g'), '');
  v_clear boolean := coalesce(p_clear_logo, false);
  v_logo boolean := p_logo_rgba is not null or p_logo_width is not null or p_logo_height is not null;
  v_version bigint; v_new bigint;
begin
  if not public.org_branding_on() then raise exception 'Company branding is switched off.'; end if;
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change its branding'; end if;
  if not exists (select 1 from public.orgs where id = p_org and kind in ('production', 'labor', 'planner')) then raise exception 'Not a company'; end if;
  if v_color is not null and v_color !~ '^#[0-9a-f]{6}$' then raise exception 'Pick a color like #1f6feb'; end if;
  if v_slogan is not null and (length(v_slogan) > 80 or v_slogan ~ '[<>]') then raise exception 'Slogan: up to 80 characters, no < or >'; end if;
  if p_expected_version is null or p_expected_version < 0 then raise exception 'Reload the page and try again.'; end if;
  if v_clear and v_logo then raise exception 'Upload a new logo or remove the current one, not both.'; end if;
  if v_logo and not coalesce(p_logo_rgba is not null and p_logo_width is not null and p_logo_height is not null
        and p_logo_width between 1 and 256 and p_logo_height between 1 and 256
        and octet_length(p_logo_rgba) = p_logo_width::bigint * p_logo_height * 4, false) then
    raise exception 'Logo: give width and height (1 to 256) and exactly width x height x 4 bytes of RGBA pixels.';
  end if;

  insert into public.org_branding (org_id, updated_by) values (p_org, auth.uid()) on conflict (org_id) do nothing;
  select b.version into v_version from public.org_branding b where b.org_id = p_org for update;
  if not public.org_branding_on() or not public.is_org_admin(p_org) then raise exception 'Only a company admin can change its branding'; end if;
  if v_version <> p_expected_version then raise exception 'Someone else changed the branding. Reload the page and try again.'; end if;

  update public.org_branding b set
    primary_color = v_color, slogan = v_slogan,
    logo_rgba   = case when v_clear then null when v_logo then p_logo_rgba   else b.logo_rgba   end,
    logo_width  = case when v_clear then null when v_logo then p_logo_width  else b.logo_width  end,
    logo_height = case when v_clear then null when v_logo then p_logo_height else b.logo_height end,
    logo_version = b.logo_version + case when v_clear or v_logo then 1 else 0 end,
    version = b.version + 1, updated_by = auth.uid(), updated_at = now()
  where b.org_id = p_org
  returning b.version into v_new;
  return v_new;
end $$;

revoke all on function public.org_branding_on(), public.org_branding_available(), public.get_org_branding(uuid),
  public.get_org_logo(uuid, bigint), public.set_org_branding(uuid, bigint, text, text, bytea, integer, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.org_branding_available(), public.get_org_branding(uuid), public.get_org_logo(uuid, bigint),
  public.set_org_branding(uuid, bigint, text, text, bytea, integer, integer, boolean) to authenticated;

-- Fail closed if anyone but the owner holds any table or column privilege (any PostgreSQL version, MAINTAIN included),
-- if a policy exists, if RLS is off, if any other branding writer exists, or if branding is on.
do $post$ begin
  if exists (select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
             where c.oid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass) and a.grantee <> c.relowner)
     or exists (select 1 from pg_attribute t where t.attrelid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass)
             and t.attnum > 0 and t.attacl is not null and cardinality(t.attacl) > 0)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('org_branding', 'org_branding_switch'))
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.org_branding'::regclass)
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.org_branding_switch'::regclass)
     or (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_org_branding', 'org_logo_check')) <> 1
     or (select enabled from public.org_branding_switch where only_row) is not false
    then raise exception 'POSTCHECK: unexpected access to company branding'; end if;
end $post$;
commit;
-- Recovery: switch company_branding off in the app, or turn the database switch off (immediate for every request):
--   update public.org_branding_switch set enabled = false, changed_at = now() where only_row;
-- company-branding.rollback-draft.sql then removes every way in while keeping the data. Forward-fix any defect.
