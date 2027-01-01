create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
-- f1, f2: rostered freelancers. f3: in-house staff only. f4: company office account (member, no roster). f5: independent (nothing).
insert into auth.users values ('00000000-0000-0000-0000-0000000000f5','i@example.com',null);
insert into public.memberships values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000f4','admin');
-- in-house staff who also has a company membership stays refused
insert into public.memberships values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000f3','member');
set test.uid = '00000000-0000-0000-0000-0000000000f5';
select pg_temp.ok('N1 independent freelancer (no company, no roster): allowed', public.outside_invoice_allowed());
select pg_temp.ok('N1b and can add a client', public.outside_client_save(null, 'Harbor Hotel', null, null) is not null);
set test.uid = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.ok('N2 rostered freelancer: still allowed', public.outside_invoice_allowed());
set test.uid = '00000000-0000-0000-0000-0000000000f3';
select pg_temp.ok('N3 in-house staff: still refused', not public.outside_invoice_allowed());
set test.uid = '00000000-0000-0000-0000-0000000000f4';
select pg_temp.ok('N4 company account, not on a roster as a freelancer: refused', not public.outside_invoice_allowed());
set test.uid = '';
select pg_temp.ok('N5 not signed in: refused', not public.outside_invoice_allowed());
delete from public.labor_roster where user_id = '00000000-0000-0000-0000-0000000000f3';
delete from public.memberships where user_id = '00000000-0000-0000-0000-0000000000f3';
set test.uid = '00000000-0000-0000-0000-0000000000f3';
select pg_temp.ok('N6 someone who left every company is independent again: allowed', public.outside_invoice_allowed());
set test.uid = '';
select pg_temp.ok('N7 still security definer with an empty search_path, signed-in users only',
  (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.outside_invoice_allowed()'::regprocedure)
  and has_function_privilege('authenticated', 'public.outside_invoice_allowed()', 'execute') and not has_function_privilege('anon', 'public.outside_invoice_allowed()', 'execute'));
