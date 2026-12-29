\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$ begin
  if c is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
insert into public.supers values ('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) from public.platform_logo_assets) = 7, 'L1 seven slots (four existing + three new)');
select pg_temp.ok((select bool_and(version = 0 and rgba is null) from public.platform_logo_assets where kind in ('watermark','watermark_dark','favicon')), 'L2 new slots start empty (built-in image)');
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false); set role authenticated;
select public.admin_save_platform_logo('watermark', 0, 2, 1, '\x0000ffff0000ffff'::bytea, false);
select public.admin_save_platform_logo('favicon', 0, 1, 1, '\xff0000ff'::bytea, false);
select public.admin_save_platform_logo('header', 0, 1, 1, '\xffffffff'::bytea, false);
select pg_temp.ok(pg_temp.fails('select public.admin_save_platform_logo(''bogus'', 0, 1, 1, ''\xffffffff''::bytea, false)'), 'L3 unknown slot refused');
reset role; select set_config('test.uid', '00000000-0000-0000-0000-0000000000b2', false); set role authenticated;
select pg_temp.ok(pg_temp.fails('select public.admin_save_platform_logo(''watermark'', 1, 1, 1, ''\xffffffff''::bytea, false)'), 'L4 only a Super Admin can upload');
reset role; select set_config('test.uid', '', false); set role anon;
select pg_temp.ok((public.platform_public_logos()->>'watermark')::int = 1 and (public.platform_public_logos()->>'favicon')::int = 1
  and (public.platform_public_logos()->>'watermark_dark')::int = 0 and (public.platform_public_logos()->>'header')::int = 1, 'L5 signed-out visitors see current public versions');
select pg_temp.ok((select width from public.get_platform_public_logo('watermark', 1)) = 2, 'L6 signed-out visitors can load a public logo');
select pg_temp.ok((select count(*) from public.get_platform_public_logo('sidebar', 1)) = 0, 'L7 side-menu logos are not public');
select pg_temp.ok((select count(*) from public.get_platform_public_logo('watermark', 0)) = 0, 'L8 only the current version loads');
select pg_temp.ok(pg_temp.fails('select * from public.platform_logo_assets'), 'L9 no direct table access');
reset role;
select pg_temp.ok((select count(*) from public.audit where action = 'platform_logo_save') = 3, 'L10 uploads audited');
select pg_temp.ok((select logo_version from public.ui_customization) = 1, 'L11 header upload still kept for older deployments');
