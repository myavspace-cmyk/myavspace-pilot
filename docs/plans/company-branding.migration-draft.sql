-- Company branding (owner request 2026-12-15), D4 revision 2 (MAVS-V1-D4-REMEDIATION-001: findings in #12 7862752114).
-- EXECUTABLE DRAFT, NOT APPLIED, NOT YET EXECUTED ANYWHERE; needs separate database approval and runtime evidence.
-- Apply with: psql -v ON_ERROR_STOP=1 -f <this file>  (one transaction).
--
-- One branding row per company: brand colour, slogan and logo. Members of that company can read it; only that
-- company's admins can change it. No Supabase Storage is used. The logo bytes live in the row, so:
--  * every publication goes through set_org_branding, which validates the bytes itself (org_logo_check), and a check
--    constraint applies the same validation to any write by any role;
--  * every read goes through get_org_branding / get_org_logo, which check, on each call, that branding is switched
--    on in the database and that the caller is a member now. There are no signed URLs: when branding is switched off
--    or a person leaves the company, their next request gets nothing;
--  * replacing or removing a logo is one locked row update with a version check; there are no separate files to
--    orphan, and each logo version number is used once;
--  * clients (anon, authenticated, service_role) get no table privileges at all; only these functions.
-- Branding stays OFF after this migration (database switch below, and the company_branding app switch). Turning it on
-- in the database is a separate approved statement:
--   update public.org_branding_switch set enabled = true, changed_at = now() where only_row;
-- Re-applying after company-branding.rollback-draft.sql is supported: kept tables and data are reused, the switch
-- stays off.
begin;
do $pre$
declare
  v_cols  text := 'org_id:uuid,primary_color:text,slogan:text,logo:bytea,logo_type:text,logo_version:bigint,version:bigint,updated_by:uuid,updated_at:timestamp with time zone';
  v_scols text := 'only_row:boolean,enabled:boolean,changed_at:timestamp with time zone';
  shape   text := 'select string_agg(attname || '':'' || format_type(atttypid, atttypmod), '','' order by attnum) from pg_attribute where attrelid = $1 and attnum > 0 and not attisdropped';
  v_b text; v_s text;
begin
  if to_regprocedure('public.is_member(uuid)') is null or to_regprocedure('public.is_org_admin(uuid)') is null
    then raise exception 'PREFLIGHT: is_member / is_org_admin missing'; end if;
  if (select prosecdef from pg_proc where oid = 'public.is_member(uuid)'::regprocedure) is not true
     or (select prosecdef from pg_proc where oid = 'public.is_org_admin(uuid)'::regprocedure) is not true
    then raise exception 'PREFLIGHT: is_member / is_org_admin are expected to be security definer'; end if;
  -- Revision 1 (Storage bucket design) must never have been applied.
  if exists (select 1 from storage.buckets where id = 'org-logos')
     or exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'org_logos_%')
     or to_regprocedure('public.set_org_branding(uuid,text,text,text,boolean)') is not null
    then raise exception 'PREFLIGHT: D4 revision 1 objects exist (org-logos bucket, policies or function); review before applying'; end if;
  if to_regclass('public.org_branding') is null and to_regclass('public.org_branding_switch') is null then
    null;                                                        -- fresh
  else
    if to_regclass('public.org_branding') is not null then execute shape into v_b using to_regclass('public.org_branding'); end if;
    if to_regclass('public.org_branding_switch') is not null then execute shape into v_s using to_regclass('public.org_branding_switch'); end if;
    if obj_description(to_regclass('public.org_branding'), 'pg_class') is distinct from 'mavs:d4:rev2'
       or obj_description(to_regclass('public.org_branding_switch'), 'pg_class') is distinct from 'mavs:d4:rev2'
       or v_b is distinct from v_cols or v_s is distinct from v_scols
      then raise exception 'PREFLIGHT: org_branding / org_branding_switch exist but are not the D4 revision 2 tables'; end if;
    if to_regprocedure('public.set_org_branding(uuid,bigint,text,text,bytea,boolean)') is not null
       or to_regprocedure('public.get_org_branding(uuid)') is not null or to_regprocedure('public.get_org_logo(uuid,bigint)') is not null
       or to_regprocedure('public.org_branding_on()') is not null or to_regprocedure('public.org_branding_available()') is not null
      then raise exception 'PREFLIGHT: already applied'; end if;
    -- Otherwise: rolled back earlier. Tables and data are kept; the functions and grants are restored below.
  end if;
end $pre$;

-- Logo validation, the same rules as src/lib/logo-check.ts (tests/unit/company-branding.media.test.mjs keeps the two in
-- step). Returns the MIME type or raises with a message for the admin. PNG, baseline/progressive JPEG or still WebP;
-- at most 512 KB and 2048 x 2048 pixels; no metadata, text, colour profiles, animation or trailing bytes. Pure function
-- with no table access; also used by the check constraint below, so it applies to writes by any role.
create or replace function public.org_logo_check(p_logo bytea) returns text
language plpgsql immutable set search_path = '' as $fn$
declare
  v_n int := coalesce(octet_length(p_logo), 0);
  v_i int; v_j int; v_k int; v_len bigint; v_t text; v_w bigint := 0; v_h bigint := 0; v_type text;
  v_depth int; v_ctype int; v_first boolean := true; v_idat boolean := false; v_plte boolean := false;
  v_m int; v_seg int; v_nc int; v_ns int; v_sof boolean := false; v_scans int := 0;
  v_names text := ''; v_x int; v_xn bigint; v_img int; v_imgt text; v_imgn bigint; v_cw bigint; v_ch bigint;
begin
  if v_n = 0 then raise exception 'Upload a PNG, JPEG or WebP logo.'; end if;
  if v_n > 524288 then raise exception 'The logo must be 512 KB or smaller.'; end if;

  if v_n >= 8 and substring(p_logo from 1 for 8) = '\x89504e470d0a1a0a'::bytea then          -- PNG
    v_type := 'image/png'; v_i := 8;
    loop
      if v_i + 12 > v_n then raise exception 'PNG: the file is cut short.'; end if;
      v_len := (get_byte(p_logo, v_i)::bigint << 24) | (get_byte(p_logo, v_i + 1) << 16) | (get_byte(p_logo, v_i + 2) << 8) | get_byte(p_logo, v_i + 3);
      if v_len > v_n - v_i - 12 then raise exception 'PNG: a chunk runs past the end of the file.'; end if;
      v_t := encode(substring(p_logo from v_i + 5 for 4), 'hex');
      -- IHDR PLTE tRNS gAMA cHRM sRGB pHYs bKGD IDAT IEND
      if v_t not in ('49484452', '504c5445', '74524e53', '67414d41', '6348524d', '73524742', '70485973', '624b4744', '49444154', '49454e44') then
        raise exception 'PNG: only image chunks are allowed. Export the logo without metadata.'; end if;
      if v_first <> (v_t = '49484452') then raise exception 'PNG: the header must come first, once.'; end if;
      if v_t = '49484452' then
        if v_len <> 13 then raise exception 'PNG: bad header.'; end if;
        v_w := (get_byte(p_logo, v_i + 8)::bigint << 24) | (get_byte(p_logo, v_i + 9) << 16) | (get_byte(p_logo, v_i + 10) << 8) | get_byte(p_logo, v_i + 11);
        v_h := (get_byte(p_logo, v_i + 12)::bigint << 24) | (get_byte(p_logo, v_i + 13) << 16) | (get_byte(p_logo, v_i + 14) << 8) | get_byte(p_logo, v_i + 15);
        v_depth := get_byte(p_logo, v_i + 16); v_ctype := get_byte(p_logo, v_i + 17);
        if not ((v_ctype = 0 and v_depth in (1, 2, 4, 8, 16)) or (v_ctype in (2, 4, 6) and v_depth in (8, 16)) or (v_ctype = 3 and v_depth in (1, 2, 4, 8)))
           or get_byte(p_logo, v_i + 18) <> 0 or get_byte(p_logo, v_i + 19) <> 0 or get_byte(p_logo, v_i + 20) > 1 then
          raise exception 'PNG: unsupported format.'; end if;
      end if;
      if v_idat and v_t not in ('49444154', '49454e44') then raise exception 'PNG: nothing but image data may follow the image data.'; end if;
      if v_t = '504c5445' then
        if v_plte or v_ctype in (0, 4) or v_len % 3 <> 0 or v_len < 3 or v_len > 768 then raise exception 'PNG: bad palette.'; end if;
        v_plte := true;
      end if;
      if v_t = '49444154' then
        -- zlib header of the image data: deflate, no preset dictionary, valid check bits
        if not v_idat and (v_len < 2 or (get_byte(p_logo, v_i + 8) & 15) <> 8 or (get_byte(p_logo, v_i + 9) & 32) <> 0
                           or ((get_byte(p_logo, v_i + 8) * 256) + get_byte(p_logo, v_i + 9)) % 31 <> 0) then
          raise exception 'PNG: the image data is not valid.'; end if;
        v_idat := true;
      end if;
      if v_t = '49454e44' then
        if v_len <> 0 or not v_idat or v_i + 12 <> v_n then raise exception 'PNG: the file must end right after the end marker.'; end if;
        exit;
      end if;
      v_first := false;
      v_i := v_i + 12 + v_len::int;
    end loop;
    if v_ctype = 3 and not v_plte then raise exception 'PNG: a palette image needs a palette.'; end if;

  elsif v_n >= 3 and get_byte(p_logo, 0) = 255 and get_byte(p_logo, 1) = 216 and get_byte(p_logo, 2) = 255 then  -- JPEG
    v_type := 'image/jpeg'; v_i := 2;
    loop
      if v_i + 2 > v_n then raise exception 'JPEG: the file is cut short.'; end if;
      if get_byte(p_logo, v_i) <> 255 then raise exception 'JPEG: damaged file.'; end if;
      v_m := get_byte(p_logo, v_i + 1);
      if v_m = 255 then v_i := v_i + 1; continue; end if;                                        -- fill byte
      -- SOF0 SOF1 SOF2 DHT SOS DQT DRI APP0 APP14 EOI
      if v_m not in (192, 193, 194, 196, 218, 219, 221, 224, 238, 217) then
        if v_m between 225 and 239 or v_m = 254 then
          raise exception 'JPEG: embedded metadata (EXIF, colour profile, comments) is not allowed. Export the logo without metadata.'; end if;
        raise exception 'JPEG: unsupported format (use baseline or progressive).';
      end if;
      if v_m = 217 then
        if v_scans = 0 or v_i + 2 <> v_n then raise exception 'JPEG: the file must end right after the end marker.'; end if;
        exit;
      end if;
      if v_i + 4 > v_n then raise exception 'JPEG: the file is cut short.'; end if;
      v_seg := (get_byte(p_logo, v_i + 2) << 8) | get_byte(p_logo, v_i + 3);
      if v_seg < 2 or v_i + 2 + v_seg > v_n then raise exception 'JPEG: a segment runs past the end of the file.'; end if;
      if v_m between 192 and 194 then
        if v_seg < 8 then raise exception 'JPEG: unsupported format.'; end if;
        v_nc := get_byte(p_logo, v_i + 9);
        if v_sof or get_byte(p_logo, v_i + 4) <> 8 or v_nc not in (1, 3) or v_seg <> 8 + 3 * v_nc then raise exception 'JPEG: unsupported format.'; end if;
        v_h := (get_byte(p_logo, v_i + 5) << 8) | get_byte(p_logo, v_i + 6);
        v_w := (get_byte(p_logo, v_i + 7) << 8) | get_byte(p_logo, v_i + 8);
        v_sof := true;
      end if;
      if v_m = 218 then                                                                          -- SOS + entropy-coded data
        if v_seg < 6 then raise exception 'JPEG: unsupported format.'; end if;
        v_ns := get_byte(p_logo, v_i + 4);
        v_scans := v_scans + 1;
        if not v_sof or v_ns < 1 or v_ns > 4 or v_seg <> 6 + 2 * v_ns or v_scans > 32 then raise exception 'JPEG: unsupported format.'; end if;
        -- The next real marker: an FF byte (at a byte boundary) not followed by 00 (stuffing), D0-D7 (restart) or FF (fill).
        v_j := v_i + 2 + v_seg;
        v_k := length((regexp_match(encode(substring(p_logo from v_j + 1), 'hex'),
                 '^((?:..)*?)ff(?:0[1-9a-f]|[1-9a-c][0-9a-f]|d[89a-f]|e[0-9a-f]|f[0-9a-e])'))[1]);
        if v_k is null then raise exception 'JPEG: the file is cut short.'; end if;
        v_i := v_j + v_k / 2;
        continue;
      end if;
      v_i := v_i + 2 + v_seg;
    end loop;
    if not v_sof then raise exception 'JPEG: no image frame.'; end if;

  elsif v_n >= 12 and substring(p_logo from 1 for 4) = '\x52494646'::bytea and substring(p_logo from 9 for 4) = '\x57454250'::bytea then  -- WebP
    v_type := 'image/webp';
    if (get_byte(p_logo, 4) | (get_byte(p_logo, 5) << 8) | (get_byte(p_logo, 6) << 16) | (get_byte(p_logo, 7)::bigint << 24)) <> v_n - 8 then
      raise exception 'WebP: the file size does not match.'; end if;
    v_i := 12;
    while v_i < v_n loop
      if v_i + 8 > v_n then raise exception 'WebP: the file is cut short.'; end if;
      v_t := encode(substring(p_logo from v_i + 1 for 4), 'hex');
      v_len := get_byte(p_logo, v_i + 4) | (get_byte(p_logo, v_i + 5) << 8) | (get_byte(p_logo, v_i + 6) << 16) | (get_byte(p_logo, v_i + 7)::bigint << 24);
      -- "VP8 " VP8L VP8X ALPH
      if v_t not in ('56503820', '5650384c', '56503858', '414c5048') then raise exception 'WebP: animation, metadata and colour profiles are not allowed.'; end if;
      if v_i + 8 + v_len + (v_len % 2) > v_n then raise exception 'WebP: a chunk runs past the end of the file.'; end if;
      v_names := v_names || case when v_names = '' then '' else ',' end || v_t;
      if v_t in ('56503820', '5650384c') then v_img := v_i + 8; v_imgt := v_t; v_imgn := v_len; end if;
      if v_t = '56503858' then v_x := v_i + 8; v_xn := v_len; end if;
      v_i := v_i + 8 + v_len::int + (v_len % 2)::int;
    end loop;
    if v_names not in ('56503820', '5650384c', '56503858,56503820', '56503858,414c5048,56503820', '56503858,5650384c') then
      raise exception 'WebP: unsupported or damaged file.'; end if;
    if v_imgt = '56503820' then                                                                 -- lossy key frame
      if v_imgn < 10 or (get_byte(p_logo, v_img) & 1) <> 0 or substring(p_logo from v_img + 4 for 3) <> '\x9d012a'::bytea then
        raise exception 'WebP: unsupported or damaged file.'; end if;
      v_w := (get_byte(p_logo, v_img + 6) | (get_byte(p_logo, v_img + 7) << 8)) & 16383;
      v_h := (get_byte(p_logo, v_img + 8) | (get_byte(p_logo, v_img + 9) << 8)) & 16383;
    else                                                                                         -- lossless
      if v_imgn < 5 or get_byte(p_logo, v_img) <> 47 or (get_byte(p_logo, v_img + 4) >> 5) <> 0 then
        raise exception 'WebP: unsupported or damaged file.'; end if;
      v_w := 1 + (((get_byte(p_logo, v_img + 2) & 63) << 8) | get_byte(p_logo, v_img + 1));
      v_h := 1 + (((get_byte(p_logo, v_img + 4) & 15) << 10) | (get_byte(p_logo, v_img + 3) << 2) | (get_byte(p_logo, v_img + 2) >> 6));
    end if;
    if v_x is not null then                                                                      -- extended: alpha only
      if v_xn <> 10 or (get_byte(p_logo, v_x) & (~16)) <> 0 or get_byte(p_logo, v_x + 1) <> 0 or get_byte(p_logo, v_x + 2) <> 0 or get_byte(p_logo, v_x + 3) <> 0 then
        raise exception 'WebP: animation, metadata and colour profiles are not allowed.'; end if;
      v_cw := 1 + (get_byte(p_logo, v_x + 4) | (get_byte(p_logo, v_x + 5) << 8) | (get_byte(p_logo, v_x + 6) << 16));
      v_ch := 1 + (get_byte(p_logo, v_x + 7) | (get_byte(p_logo, v_x + 8) << 8) | (get_byte(p_logo, v_x + 9) << 16));
      if v_cw <> v_w or v_ch <> v_h or (position('414c5048' in v_names) > 0 and (get_byte(p_logo, v_x) & 16) = 0) then
        raise exception 'WebP: damaged file.'; end if;
    end if;
  else
    raise exception 'Upload a PNG, JPEG or WebP logo.';
  end if;

  if v_w < 1 or v_h < 1 or v_w > 2048 or v_h > 2048 then raise exception 'The logo must be at most 2048 x 2048 pixels.'; end if;
  return v_type;
end $fn$;

create table if not exists public.org_branding (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  primary_color text check (primary_color is null or primary_color ~ '^#[0-9a-f]{6}$'),
  slogan text check (slogan is null or (length(slogan) between 1 and 80 and slogan !~ '[<>\r\n]')),
  logo bytea,
  logo_type text check (logo_type is null or logo_type in ('image/png', 'image/jpeg', 'image/webp')),
  logo_version bigint not null default 0 check (logo_version >= 0),   -- +1 on every logo change; never reused
  version bigint not null default 0 check (version >= 0),             -- +1 on every save (stale saves are refused)
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  constraint org_branding_logo_pair check ((logo is null) = (logo_type is null)),
  constraint org_branding_logo_valid check (logo is null or public.org_logo_check(logo) = logo_type));
comment on table public.org_branding is 'mavs:d4:rev2';
-- One row: branding is off in the database until a separately approved update turns it on.
create table if not exists public.org_branding_switch (
  only_row boolean primary key default true check (only_row),
  enabled boolean not null default false,
  changed_at timestamptz not null default now());
comment on table public.org_branding_switch is 'mavs:d4:rev2';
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

-- Branding settings for one company: members only, only while branding is on. No logo bytes here.
create or replace function public.get_org_branding(p_org uuid)
returns table (org_id uuid, primary_color text, slogan text, logo_type text, logo_version bigint, version bigint)
language sql stable security definer set search_path = '' as $$
  select b.org_id, b.primary_color, b.slogan, b.logo_type, b.logo_version, b.version
  from public.org_branding b
  where b.org_id = p_org and public.org_branding_on() and public.is_member(p_org);
$$;

-- The logo bytes: members only, only while branding is on, checked on every request. If the caller already has the
-- current version (p_known_version), the bytes are left out.
create or replace function public.get_org_logo(p_org uuid, p_known_version bigint default null)
returns table (logo bytea, logo_type text, logo_version bigint)
language sql stable security definer set search_path = '' as $$
  select case when b.logo_version = p_known_version then null else b.logo end, b.logo_type, b.logo_version
  from public.org_branding b
  where b.org_id = p_org and b.logo is not null and public.org_branding_on() and public.is_member(p_org);
$$;

-- Admin-only save. Serialised per company: the row is locked, rights and the switch are re-checked under the lock, and a
-- save made from an out-of-date page (p_expected_version) is refused. Returns the new version.
create or replace function public.set_org_branding(p_org uuid, p_expected_version bigint, p_color text, p_slogan text,
                                                   p_logo bytea default null, p_clear_logo boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_color text := lower(nullif(trim(coalesce(p_color, '')), ''));
  v_slogan text := nullif(regexp_replace(trim(coalesce(p_slogan, '')), '\s+', ' ', 'g'), '');
  v_clear boolean := coalesce(p_clear_logo, false);
  v_type text; v_version bigint; v_new bigint;
begin
  if not public.org_branding_on() then raise exception 'Company branding is switched off.'; end if;
  if not public.is_org_admin(p_org) then raise exception 'Only a company admin can change its branding'; end if;
  if not exists (select 1 from public.orgs where id = p_org and kind in ('production', 'labor', 'planner')) then raise exception 'Not a company'; end if;
  if v_color is not null and v_color !~ '^#[0-9a-f]{6}$' then raise exception 'Pick a color like #1f6feb'; end if;
  if v_slogan is not null and (length(v_slogan) > 80 or v_slogan ~ '[<>]') then raise exception 'Slogan: up to 80 characters, no < or >'; end if;
  if p_expected_version is null or p_expected_version < 0 then raise exception 'Reload the page and try again.'; end if;
  if v_clear and p_logo is not null then raise exception 'Upload a new logo or remove the current one, not both.'; end if;
  if p_logo is not null then v_type := public.org_logo_check(p_logo); end if;

  insert into public.org_branding (org_id, updated_by) values (p_org, auth.uid()) on conflict (org_id) do nothing;
  select b.version into v_version from public.org_branding b where b.org_id = p_org for update;
  if not public.org_branding_on() or not public.is_org_admin(p_org) then raise exception 'Only a company admin can change its branding'; end if;
  if v_version <> p_expected_version then raise exception 'Someone else changed the branding. Reload the page and try again.'; end if;

  update public.org_branding b set
    primary_color = v_color, slogan = v_slogan,
    logo = case when v_clear then null when p_logo is not null then p_logo else b.logo end,
    logo_type = case when v_clear then null when p_logo is not null then v_type else b.logo_type end,
    logo_version = b.logo_version + case when v_clear or p_logo is not null then 1 else 0 end,
    version = b.version + 1, updated_by = auth.uid(), updated_at = now()
  where b.org_id = p_org
  returning b.version into v_new;
  return v_new;
end $$;

revoke all on function public.org_logo_check(bytea), public.org_branding_on(), public.org_branding_available(),
  public.get_org_branding(uuid), public.get_org_logo(uuid, bigint), public.set_org_branding(uuid, bigint, text, text, bytea, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.org_branding_available(), public.get_org_branding(uuid), public.get_org_logo(uuid, bigint),
  public.set_org_branding(uuid, bigint, text, text, bytea, boolean) to authenticated;

-- Fail closed if anyone but the owner holds any table or column privilege (any PostgreSQL version, MAINTAIN included),
-- if a policy exists, or if branding is on.
do $post$ begin
  if exists (select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
             where c.oid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass) and a.grantee <> c.relowner)
     or exists (select 1 from pg_attribute t where t.attrelid in ('public.org_branding'::regclass, 'public.org_branding_switch'::regclass)
             and t.attnum > 0 and t.attacl is not null and cardinality(t.attacl) > 0)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('org_branding', 'org_branding_switch'))
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.org_branding'::regclass)
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.org_branding_switch'::regclass)
     or (select enabled from public.org_branding_switch where only_row) is not false
    then raise exception 'POSTCHECK: unexpected access to company branding'; end if;
end $post$;
commit;
-- Recovery: switch company_branding off in the app, or turn the database switch off (immediate for every request):
--   update public.org_branding_switch set enabled = false, changed_at = now() where only_row;
-- company-branding.rollback-draft.sql then removes every way in while keeping the data. Forward-fix any defect.
