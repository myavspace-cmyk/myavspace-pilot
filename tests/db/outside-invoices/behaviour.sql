create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
create or replace function pg_temp.err(n text, q text, want text) returns void language plpgsql as $$
declare m text;
begin
  begin execute q; m := null; exception when others then m := sqlerrm; end;
  perform pg_temp.ok(n || coalesce(' [' || m || ']', ''), case when want is null then m is null else position(want in coalesce(m, '')) > 0 end);
end $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to public;
-- Who
set test.uid = '00000000-0000-0000-0000-0000000000f3';
select pg_temp.ok('O1 in-house staff: not allowed', not public.outside_invoice_allowed());
select pg_temp.err('O1b in-house staff can''t add clients', $q$select public.outside_client_save(null, 'Acme', null, null)$q$, 'Only freelancers');
set test.uid = '00000000-0000-0000-0000-0000000000f4';
select pg_temp.err('O2 no roster: not allowed', $q$select public.outside_client_save(null, 'Acme', null, null)$q$, 'Only freelancers');
set test.uid = '';
select pg_temp.err('O3 not signed in: not allowed', $q$select public.outside_client_save(null, 'Acme', null, null)$q$, 'Only freelancers');
-- Clients
set test.uid = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.ok('C0 freelancers are allowed', public.outside_invoice_allowed());
insert into ids values ('c1', public.outside_client_save(null, '  Harbor Hotel  ', ' Events@Harbor.example ', '1 Pier Rd'));
select pg_temp.ok('C1 client saved, trimmed, email lower-cased', (select name = 'Harbor Hotel' and email = 'events@harbor.example' and address = '1 Pier Rd' from public.outside_clients_mine()));
select pg_temp.err('C2 bad email refused', $q$select public.outside_client_save(null, 'X', 'a@b.example, c@d.example', null)$q$, 'Enter one valid email');
select pg_temp.err('C3 name required', $q$select public.outside_client_save(null, '   ', null, null)$q$, 'Enter the company name');
select pg_temp.err('C4 email optional', $q$select public.outside_client_save(null, 'Walk-in', '', null)$q$, null);
-- Invoices
insert into ids values ('i1', public.outside_invoice_save(null, (select v from ids where k = 'c1'),
  '[{"label":"A1 audio, Sat","qty":10,"rate":55},{"label":"Mileage","qty":1,"rate":"42.50"}]', 7, current_date + 15, ' Net 15 '));
select pg_temp.ok('I1 draft made: totals worked out in the database, number given, client copied',
  (select number ~ '^OI-[0-9]+$' and status = 'draft' and subtotal = 592.50 and total = 633.98 and tax_rate = 7 and client_name = 'Harbor Hotel'
     and client_email = 'events@harbor.example' and notes = 'Net 15' and lines -> 0 ->> 'amount' = '550.00' from public.outside_invoices where id = (select v from ids where k = 'i1')));
select pg_temp.err('I2a no lines refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[]'), 'Add at least one line');
select pg_temp.err('I2b 51 lines refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'),
  (select jsonb_agg(jsonb_build_object('label', 'x', 'qty', 1, 'rate', 1)) from generate_series(1, 51))), 'Up to 50 lines');
select pg_temp.err('I2c zero quantity refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[{"label":"x","qty":0,"rate":1}]'), 'Quantity must be more than 0');
select pg_temp.err('I2d negative rate refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[{"label":"x","qty":1,"rate":-5}]'), 'Rate must be between');
select pg_temp.err('I2e text quantity refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[{"label":"x","qty":"ten","rate":1}]'), 'needs a number');
select pg_temp.err('I2f no description refused', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[{"label":" ","qty":1,"rate":1}]'), 'needs a description');
select pg_temp.err('I2g tax over 30% refused', format('select public.outside_invoice_save(null, %L, %L, 31, null, null)', (select v from ids where k = 'c1'), '[{"label":"x","qty":1,"rate":1}]'), 'Tax must be between');
-- Privacy
set test.uid = '00000000-0000-0000-0000-0000000000f2';
select pg_temp.ok('P1 another freelancer sees none of it', (select count(*) from public.outside_clients_mine()) = 0 and (select count(*) from public.outside_invoices_mine()) = 0
  and public.outside_invoice_get((select v from ids where k = 'i1')) is null);
select pg_temp.err('P2 and can''t bill someone else''s client', format('select public.outside_invoice_save(null, %L, %L, 0, null, null)', (select v from ids where k = 'c1'), '[{"label":"x","qty":1,"rate":1}]'), 'Pick one of your clients');
select pg_temp.err('P3 or change or send their invoice', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i1'), 'sent'), 'Invoice not found');
select pg_temp.err('P4 or email it', format('select public.invoice_share_send(%L, %L, %L)', 'outside', (select v from ids where k = 'i1'), 'a@b.example'), 'Invoice not found');
-- Status flow
set test.uid = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.err('S1 drafts can''t be emailed', format('select public.invoice_share_send(%L, %L, %L)', 'outside', (select v from ids where k = 'i1'), 'a@b.example'), 'Invoice not found');
select pg_temp.err('S2 mark sent', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i1'), 'sent'), null);
select pg_temp.err('S3 sent invoices can''t be edited', format('select public.outside_invoice_save(%L, %L, %L, 0, null, null)', (select v from ids where k = 'i1'), (select v from ids where k = 'c1'), '[{"label":"x","qty":1,"rate":1}]'), 'Only drafts can be changed');
select pg_temp.err('S4 emailing a sent outside invoice works', format('select public.invoice_share_send(%L, %L, %L)', 'outside', (select v from ids where k = 'i1'), 'events@harbor.example'), null);
select pg_temp.ok('S4b email reads right', (select vars ->> 'org' = 'Fran Tech' and vars ->> 'title' ~ '^OI-' and vars ->> 'amount' = '$633.98' and vars ->> 'reply_to' = 'f@example.com'
  from public.email_outbox where type_key = 'invoice_share'));
set test.uid = '';
select pg_temp.ok('S4c the private link shows it to the recipient, with the address but no payment note',
  (with v as materialized (select public.invoice_share_view(substr(vars ->> 'link', 15)) d from public.email_outbox where type_key = 'invoice_share')
   select d ->> 'kind' = 'outside' and d ->> 'to' = 'Harbor Hotel' and d ->> 'to_address' = '1 Pier Rd' and (d ->> 'total')::numeric = 633.98 and not (d ? 'paid_note') and not (d ? 'user_id') from v));
set test.uid = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.err('S5 mark paid with a note', format('select public.outside_invoice_set(%L, %L, %L)', (select v from ids where k = 'i1'), 'paid', 'Check #1042'), null);
select pg_temp.ok('S5b recorded paid', (select status = 'paid' and paid_at is not null and paid_note = 'Check #1042' from public.outside_invoices where id = (select v from ids where k = 'i1')));
select pg_temp.err('S6 undo paid', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i1'), 'sent'), null);
select pg_temp.err('S7 void', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i1'), 'void'), null);
select pg_temp.err('S8 void can''t be deleted', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i1'), 'delete'), 'isn''t possible');
insert into ids values ('i2', public.outside_invoice_save(null, (select v from ids where k = 'c1'), '[{"label":"x","qty":1,"rate":1}]', 0, null, null));
select pg_temp.err('S9 drafts can be deleted', format('select public.outside_invoice_set(%L, %L, null)', (select v from ids where k = 'i2'), 'delete'), null);
select pg_temp.err('S10 deleting a client keeps its invoices', format('select public.outside_client_delete(%L)', (select v from ids where k = 'c1')), null);
select pg_temp.ok('S10b', (select client_id is null and client_name = 'Harbor Hotel' from public.outside_invoices where id = (select v from ids where k = 'i1')));
-- Permissions
select pg_temp.ok('G1 no direct table access; nothing open to the public',
  not has_table_privilege('authenticated', 'public.outside_invoices', 'select') and not has_table_privilege('authenticated', 'public.outside_clients', 'select')
  and not has_table_privilege('anon', 'public.outside_invoices', 'select')
  and not has_function_privilege('anon', 'public.outside_invoice_save(uuid,uuid,jsonb,numeric,date,text)', 'execute')
  and not has_function_privilege('anon', 'public.outside_invoice_get(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.outside_email_ok(text)', 'execute')
  and has_function_privilege('authenticated', 'public.outside_invoice_save(uuid,uuid,jsonb,numeric,date,text)', 'execute'));
select pg_temp.ok('G2 row security on; every new function security definer (or pure) with an empty search_path',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.outside_invoices'::regclass, 'public.outside_clients'::regclass))
  and (select bool_and((p.prosecdef or p.proname = 'outside_email_ok') and p.proconfig @> array['search_path=""']) and count(*) = 9
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'outside_%'));
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.ok('G3 deleting the account deletes its clients and invoices', (select count(*) from public.outside_invoices) = 0 and (select count(*) from public.outside_clients) = 0);
