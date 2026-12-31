\i tests/db/marketing-safeguards/helpers.sql
select pg_temp.ok('R1 resume / not-send functions, hold marker and rollback table removed',
  to_regprocedure('public.admin_email_resume_held(integer)') is null and to_regprocedure('public.admin_email_discard_held(integer)') is null
  and to_regprocedure('public.email_hold_reason()') is null and to_regclass('public.rollback_marketing_send_hold') is null);
select pg_temp.ok('R2 the earlier claim and its grants are back', to_regprocedure('public.email_claim(integer,text[])') is not null
  and has_function_privilege('service_role', 'public.email_claim(integer,text[])', 'execute') and not has_function_privilege('authenticated', 'public.email_claim(integer,text[])', 'execute'));
update public.pilot_settings set value = '' where key = 'mailing_address';
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('rb_after', 'announcement', '00000000-0000-0000-0000-00000000000b', 'admin-b@example.test');
select pg_temp.ok('R3 after rollback there is no send-time hold (behaviour of #194 alone)',
  (select count(*) from jsonb_array_elements(public.email_claim(10, array['marketing_design_v1'])) e where e ->> 'key' = 'rb_after') = 1);
select pg_temp.ok('R4 no email rows lost', (select count(*) from public.email_outbox where idem_key in ('rb_held','drop1','h1_mk','inflight')) = 4);
