\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$ begin
  if c is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('test.uid', coalesce(u, ''), false); end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return ''; exception when others then return sqlerrm; end $$;
\set PAID '10000000-0000-0000-0000-000000000001'
\set FREE '10000000-0000-0000-0000-000000000002'
\set OTHER '10000000-0000-0000-0000-000000000003'
\set A '00000000-0000-0000-0000-0000000000a1'
\set M '00000000-0000-0000-0000-0000000000b2'
\set F '00000000-0000-0000-0000-0000000000c3'
insert into auth.users values (:'A'), (:'M'), (:'F');
insert into public.orgs values (:'PAID', 'Acme AV Productions', 'production', null), (:'FREE', 'Free Labor Co', 'labor', null), (:'OTHER', 'Other Events', 'planner', null);
insert into public.memberships values (:'PAID', :'A', 'admin'), (:'PAID', :'M', 'member'), (:'FREE', :'F', 'admin'), (:'OTHER', :'F', 'admin');
insert into public.profiles values (:'A', 'Ann Admin');
insert into public.sandbox_plans values (:'PAID', 'org', 'co_flat', 'active', null), (:'FREE', 'org', 'free', 'active', null), (:'OTHER', 'org', 'pl_std', 'canceled', null);
insert into public.org_branding (org_id, primary_color, slogan, logo_rgba, logo_width, logo_height, logo_version) values (:'PAID', '#1f6feb', 'We light shows', '\xffffffff', 1, 1, 4);

select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.company_admin_orgs()) = 1 and public.company_admin_orgs()->0->>'name' = 'Acme AV Productions', 'C1 admin of a paid company gets the panel');
select pg_temp.ok(public.company_signin_get(:'PAID')->>'suggested' = 'acme-av-productions' and (public.company_signin_get(:'PAID')->>'enabled')::boolean = false, 'C2 link suggested from the name, off by default');
reset role; select pg_temp.as_user(:'M'); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.company_admin_orgs()) = 0 and pg_temp.err(format('select public.company_signin_get(%L)', :'PAID')) like 'Only admins%', 'C3 plain members don''t');
reset role; select pg_temp.as_user(:'F'); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.company_admin_orgs()) = 0, 'C4 admins of free or canceled plans don''t');
select pg_temp.ok(pg_temp.err(format('select public.company_signin_save(%L, %L, true)', :'FREE', 'free-labor')) like 'Only admins%', 'C5 free company can''t make a link');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok(pg_temp.err(format('select public.company_signin_save(%L, %L, true)', :'PAID', 'mavs-admin')) like '%reserved%', 'C6 reserved names refused');
select pg_temp.ok(pg_temp.err(format('select public.company_signin_save(%L, %L, true)', :'PAID', 'Bad Name!')) like 'Use 3 to 40%', 'C7 bad names refused');
select pg_temp.ok(pg_temp.err(format('select public.company_signin_save(%L, %L, true)', :'PAID', 'a--b')) like 'Use 3 to 40%', 'C8 double dash refused');
select public.company_signin_save(:'PAID', 'Acme-AV', false);
reset role; set role anon;
select pg_temp.ok(public.company_signin_public('acme-av') is null, 'C9 link that is off shows nothing');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select public.company_signin_save(:'PAID', 'acme-av', true);
reset role; set role anon;
select pg_temp.ok(public.company_signin_public('ACME-AV')->>'name' = 'Acme AV Productions' and (public.company_signin_public('acme-av')->>'logo_version')::int = 4
  and public.company_signin_public('acme-av')->>'color' = '#1f6feb', 'C10 link that is on shows name, color and logo to anyone');
select pg_temp.ok((select logo_width from public.company_signin_logo('acme-av', 4)) = 1 and (select count(*) from public.company_signin_logo('acme-av', 3)) = 0, 'C11 logo loads for the current version only');
select pg_temp.ok(pg_temp.err('select * from public.company_signin_links') <> '' and pg_temp.err('select public.company_signin_save(null, ''x'', true)') <> '', 'C12 signed-out visitors can''t read the table or save');
reset role;
update public.org_branding_switch set enabled = false;
set role anon;
select pg_temp.ok(public.company_signin_public('acme-av')->>'color' is null and (public.company_signin_public('acme-av')->>'logo_version')::int = 0
  and (select count(*) from public.company_signin_logo('acme-av', 4)) = 0, 'C13 branding switched off: name only');
reset role; update public.org_branding_switch set enabled = true;
update public.sandbox_plans set status = 'canceled' where payer = :'PAID';
set role anon;
select pg_temp.ok(public.company_signin_public('acme-av') is null, 'C14 leaving the paid plan turns the link off by itself');
reset role; update public.sandbox_plans set status = 'active' where payer = :'PAID';
update public.orgs set moderated_at = now() where id = :'PAID';
set role anon;
select pg_temp.ok(public.company_signin_public('acme-av') is null, 'C15 moderated company: no link');
reset role; update public.orgs set moderated_at = null where id = :'PAID';
update public.sandbox_plans set plan = 'co_pct' where payer = :'PAID';
set role anon;
select pg_temp.ok(public.company_signin_public('acme-av') is not null, 'C16 pay-as-you-do-business counts as paid');
reset role;
-- another paid company can't take the same name
insert into public.sandbox_plans values (:'OTHER' , 'org', 'pl_std', 'active', null) on conflict (payer) do update set status = 'active';
select pg_temp.as_user(:'F'); set role authenticated;
select pg_temp.ok(pg_temp.err(format('select public.company_signin_save(%L, %L, true)', :'OTHER', 'acme-av')) like 'Another company%', 'C17 names are unique');
reset role; select pg_temp.as_user(:'A'); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.company_admin_log_list(:'PAID')) = 2 and public.company_admin_log_list(:'PAID')->0->>'action' = 'signin_link.on'
  and public.company_admin_log_list(:'PAID')->0->>'who' = 'Ann Admin', 'C18 changes are in the company admin log');
select pg_temp.ok(pg_temp.err(format('select public.company_admin_log_list(%L)', :'OTHER')) like 'Only admins%', 'C19 log is per company');
reset role;
select pg_temp.ok(pg_temp.err('update public.company_admin_log set action = ''x''') like 'Audit records%', 'C20 log can''t be changed');
