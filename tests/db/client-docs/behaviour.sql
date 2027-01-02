create function pg_temp.ok(w text, c boolean) returns void language plpgsql as $$ begin if c is true then raise notice 'PASS: %', w; else raise exception 'FAIL: %', w; end if; end $$;
create function pg_temp.fails(w text, q text, m text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then if sqlerrm ilike '%' || m || '%' then raise notice 'PASS: %', w; return; end if; raise exception 'FAIL: % (%)', w, sqlerrm; end;
  raise exception 'FAIL: % (no error)', w; end $$;
create function pg_temp.who(n int) returns void language sql as $$ select set_config('test.uid', '00000000-0000-4000-8000-00000000000' || n, false) $$;
create temp table t (id uuid, inv uuid); insert into t values (null, null); grant all on t to authenticated, anon;
\set L '''10000000-0000-4000-8000-000000000001'''
\set DOC '''{"client_name":"Summit Ridge","head":{"event":"Expo"},"issued":"2026-11-25","fee_pct":"10","deposit_pct":"50","days":[{"title":"SUN | SETUP","rows":[{"area":"GS","position":"A2","call":"7 AM - 6 PM","qty":"1","hrs":"10","rate":"700"},{"position":"V1","qty":"1","hrs":"10","rate":"700"},{"position":"Video Utility","hrs":"10","rate":"450"},{"position":"Stagehand","qty":"8","hrs":"10","rate":"450"},{"position":"Forklift","hrs":"10","rate":"550"},{"position":"Stagehand","qty":"8","hrs":"10","rate":"450"},{"position":"Breakout","qty":"4","hrs":"10","rate":"550"},{"position":"","rate":""}]}]}'''
set role authenticated;
select pg_temp.who(1);
update t set id = public.client_doc_save(null, :L, 'quote', :DOC);
select pg_temp.ok('C1 totals match the sheet: subtotal, 10% fee, total', (d->>'subtotal')::numeric = 11800 and (d->>'fee')::numeric = 1180 and (d->>'total')::numeric = 12980) from t, public.client_doc_get(t.id) d;
select pg_temp.ok('C2 blank lines are dropped and numbers start at 1001', jsonb_array_length(d->'days'->0->'rows') = 7 and d->>'number' = 'Q-1001') from t, public.client_doc_get(t.id) d;
select public.client_doc_settings_save(:L, '{"color":"#8004C4","fee_pct":"10","terms_days":"30","final_pay":"Mail a check"}');
select public.client_doc_set(id, 'sent') from t;
select public.client_doc_settings_save(:L, '{"final_pay":"Changed"}');
select pg_temp.ok('C4 a sent document keeps the payment instructions it was sent with', d->'company'->>'final_pay' = 'Mail a check') from t, public.client_doc_get(t.id) d;
select pg_temp.fails('C5 a sent document is locked', format('select public.client_doc_save(%L, null, null, %L)', id, :DOC), 'Only drafts') from t;
select public.client_doc_set(id, 'accepted') from t;
update t set inv = public.client_doc_copy(id, 'invoice');
select pg_temp.ok('C6 quote to invoice: new draft, same total, net terms, no deposit assumed', d->>'number' = 'INV-1001' and d->>'status' = 'draft' and (d->>'total')::numeric = 12980 and d->>'due_date' = '2027-01-10' and (d->>'deposit_received')::numeric = 0) from t, public.client_doc_get(t.inv) d;
select pg_temp.fails('C7 deposit can''t exceed the total', format('select public.client_doc_save(%L, null, null, %L)', inv, (:DOC::jsonb || '{"deposit_received":"99999"}')), 'more than the total') from t;
select pg_temp.fails('C8 bad numbers are refused', format('select public.client_doc_save(%L, null, null, %L)', inv, '{"client_name":"x","days":[{"rows":[{"position":"A","rate":"-5"}]}]}'), 'must be a number') from t;
select pg_temp.fails('C9 a paid step is refused for a draft', format('select public.client_doc_set(%L, %L)', inv, 'paid'), 'isn''t possible') from t;
select pg_temp.who(2);
select pg_temp.ok('C10 a non-admin coworker sees nothing', public.client_doc_get(id) is null and public.client_doc_settings_get(:L) is null and not exists (select 1 from public.client_docs_list(:L))) from t;
select pg_temp.who(3);
select pg_temp.ok('C11 another company''s admin sees nothing', public.client_doc_get(id) is null and public.client_doc_settings_get(:L) is null and not exists (select 1 from public.client_docs_list(:L))) from t;
select pg_temp.fails('C12 another company''s admin can''t change or copy', format('select public.client_doc_copy(%L, %L)', id, 'quote'), 'Not found') from t;
select pg_temp.fails('C13 another company''s admin can''t write here', format('select public.client_doc_save(null, %L, %L, %L)', :L, 'quote', :DOC), 'Only a company admin') ;
select pg_temp.who(4);
select pg_temp.fails('C14 planner companies can''t use it', format('select public.client_doc_save(null, %L, %L, %L)', '10000000-0000-4000-8000-000000000003', 'quote', :DOC), 'Only a company admin');
select pg_temp.fails('C15 no direct table access', 'select * from public.client_docs', 'permission denied');
select pg_temp.fails('C16 no direct settings access', 'select * from public.client_doc_settings', 'permission denied');
reset role; set role anon;
select pg_temp.fails('C17 signed-out visitors can''t call it', 'select public.client_docs_list(null)', 'permission denied');
reset role;
select pg_temp.ok('C3 overtime is 1.5x the hourly rate', (select subtotal from public.client_doc_days('[{"rows":[{"position":"A","qty":"2","hrs":"10","ot":"2","rate":"450"}]}]')) = 1170);
