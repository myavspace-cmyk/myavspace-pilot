-- Compensation test data on top of seed.sql + actions.sh (fictional). Used by paytests.sh.
update labor_roster set default_rate = 40 + (right(user_id::text,2))::int, rate_unit='hour', notes='note for '||right(user_id::text,2);
insert into labor_roster (labor_org, user_id, staff, default_rate, rate_unit, notes) values ('a0000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000000010', true, 70, 'hour', 'E private note');
insert into offer_pay (offer_id, pay_rate, pay_unit) select id, 40, 'hour' from offers;
insert into staffing_requests select (jsonb_populate_record(null::staffing_requests, to_jsonb(s) || jsonb_build_object('id','f0000000-0000-4000-8000-000000000001','labor_org','a0000000-0000-4000-8000-00000000000d'))).* from staffing_requests s limit 1;
insert into offers select (jsonb_populate_record(null::offers, to_jsonb(o) || jsonb_build_object('id','f1000000-0000-4000-8000-000000000001','request_id','f0000000-0000-4000-8000-000000000001','freelancer_id','00000000-0000-4000-8000-000000000003','sent_by','00000000-0000-4000-8000-000000000008'))).* from offers o limit 1;
insert into offer_pay (offer_id, pay_rate, pay_unit) values ('f1000000-0000-4000-8000-000000000001', 52, 'hour');
insert into offers select (jsonb_populate_record(null::offers, to_jsonb(o) || jsonb_build_object('id','f1000000-0000-4000-8000-000000000002','freelancer_id','00000000-0000-4000-8000-000000000002'))).* from offers o where id='f1000000-0000-4000-8000-000000000001';
insert into offer_pay (offer_id, pay_rate, pay_unit) values ('f1000000-0000-4000-8000-000000000002', 49, 'hour');
insert into crew_invoices (user_id, labor_org, lines, total) values ('00000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-00000000000d','[]',520), ('00000000-0000-4000-8000-000000000010','a0000000-0000-4000-8000-00000000000b','[]',400), ('00000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-00000000000d','[]',300);
-- A non-admin labor-company staff member (B) who exists before migration 0b (backfill case).
insert into public.pilot_invites (email, full_name, role, org_id, freelancer_of) values ('laborstaff@test.local','Labor Staff','member','a0000000-0000-4000-8000-00000000000b',null);
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-4000-8000-000000000011','laborstaff@test.local',now());
insert into public.pilot_invites (email, full_name, role, org_id, freelancer_of) values ('laborlate@test.local','Labor Late Joiner','member','a0000000-0000-4000-8000-00000000000b',null);
