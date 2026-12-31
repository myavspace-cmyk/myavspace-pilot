\i tests/db/marketing-safeguards/helpers.sql
-- After the rollback, everything behaves exactly as before the migration (including what the migration was protecting against).
select pg_temp.ok('R1 old claim signature is back, new one gone', to_regprocedure('public.email_claim(integer)') is not null and to_regprocedure('public.email_claim(integer,text[])') is null);
select pg_temp.ok('R2 old claim grants restored', has_function_privilege('service_role', 'public.email_claim(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.email_claim(integer)', 'execute') and not has_function_privilege('anon', 'public.email_claim(integer)', 'execute'));
select pg_temp.ok('R3 helpers and rollback table removed', to_regprocedure('public.comm_postal_check(text,text[])') is null
  and to_regprocedure('public.comm_design_check(text,text[],text)') is null and to_regprocedure('public.comm_is_design(text)') is null
  and to_regclass('public.rollback_marketing_safeguards') is null);
select pg_temp.err('R4 save is back to the old rules (design as Service accepted)', format('select public.admin_comm_save(null, %L::jsonb)', pg_temp.msg('service','email', pg_temp.design())), null);
\i tests/db/marketing-safeguards/queue.sql
select pg_temp.ok('R5 old claim hands out designed emails again', (select count(*) from jsonb_array_elements(public.email_claim(10)) j where j ->> 'body' like 'MAVS-MARKETING-DESIGN-V1%') = 3);
select pg_temp.ok('R6 no data lost: messages, deliveries and outbox rows all still there',
  (select count(*) from public.comm_messages) >= 3 and (select count(*) from public.comm_deliveries) = 6 and (select count(*) from public.email_outbox) = 7);
