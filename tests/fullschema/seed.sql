-- Fictional data for local full-schema tests. Run as the database owner; user actions go through RPCs as each user.
\set ON_ERROR_STOP 1
insert into public.orgs (id, name, kind) values
 ('a0000000-0000-4000-8000-00000000000d','Test Productions','production'), ('a0000000-0000-4000-8000-00000000000e','Rival Productions','production'),
 ('a0000000-0000-4000-8000-00000000000a','Test Planning','planner'), ('a0000000-0000-4000-8000-00000000000b','Test Labor','labor');
insert into public.pilot_invites (email, full_name, role, org_id, freelancer_of) values
 ('admin@test.local','Prod Admin','admin','a0000000-0000-4000-8000-00000000000d',null),
 ('tech@test.local','House Tech','member','a0000000-0000-4000-8000-00000000000d',null),
 ('tech2@test.local','House Tech Two','member','a0000000-0000-4000-8000-00000000000d',null),
 ('planner@test.local','Planner','admin','a0000000-0000-4000-8000-00000000000a',null),
 ('rival@test.local','Rival Admin','admin','a0000000-0000-4000-8000-00000000000e',null),
 ('duala@test.local','Tech + Rival Admin','member','a0000000-0000-4000-8000-00000000000d',null),
 ('dualp@test.local','Tech + Planner','member','a0000000-0000-4000-8000-00000000000d',null),
 ('labordept@test.local','Labor Dept','member','a0000000-0000-4000-8000-00000000000d',null),
 ('provider@test.local','Labor Provider','admin','a0000000-0000-4000-8000-00000000000b',null),
 ('free@test.local','Freelancer',  'member', null, 'a0000000-0000-4000-8000-00000000000b');
insert into auth.users (id, email, email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001','admin@test.local',now()), ('00000000-0000-4000-8000-000000000002','tech@test.local',now()),
 ('00000000-0000-4000-8000-000000000003','tech2@test.local',now()), ('00000000-0000-4000-8000-000000000004','planner@test.local',now()),
 ('00000000-0000-4000-8000-000000000005','rival@test.local',now()), ('00000000-0000-4000-8000-000000000006','duala@test.local',now()),
 ('00000000-0000-4000-8000-000000000007','dualp@test.local',now()), ('00000000-0000-4000-8000-000000000008','labordept@test.local',now()),
 ('00000000-0000-4000-8000-000000000009','provider@test.local',now()), ('00000000-0000-4000-8000-000000000010','free@test.local',now());
update public.memberships set department = 'labor' where user_id = '00000000-0000-4000-8000-000000000008';
insert into public.memberships (org_id, user_id, role) values ('a0000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000000006','admin'),
 ('a0000000-0000-4000-8000-00000000000a','00000000-0000-4000-8000-000000000007','member');
insert into public.labor_roster (labor_org, user_id, staff, rate_unit) select 'a0000000-0000-4000-8000-00000000000d', u::uuid, true, 'hour'
 from unnest(array['00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000008']) u;
update public.orgs set listed = true where id = 'a0000000-0000-4000-8000-00000000000d';
insert into public.events (id, name, venue, city, start_date, end_date, planner_org, production_org) values
 ('e0000000-0000-4000-8000-000000000001','Test Summit','Hall A','Chicago', current_date + 20, current_date + 21,'a0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-00000000000d'),
 ('e0000000-0000-4000-8000-000000000002','Rival Show','Hall C','Denver', current_date + 25, current_date + 25,'a0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-00000000000e');
-- Third show with no quote yet (so business rules don't mask access checks); a booked freelancer from the labor company on show 1.
insert into public.events (id, name, venue, city, start_date, end_date, planner_org, production_org) values
 ('e0000000-0000-4000-8000-000000000003','Fresh Show','Hall D','Chicago', current_date + 40, current_date + 40,'a0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-00000000000d');
insert into public.staffing_requests (id, event_id, position, work_date, call_time, hours, headcount, labor_org, status) values
 ('5e000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001','A1', current_date + 20, '08:00', 8, 1, 'a0000000-0000-4000-8000-00000000000b', 'filled');
insert into public.offers (request_id, event_id, freelancer_id, status, sent_by) values
 ('5e000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','confirmed','00000000-0000-4000-8000-000000000009');
-- Position directory rows (the pilot imports a directory; the local schema starts empty).
insert into public.av_departments (id, key, name) values ('d0000000-0000-4000-8000-00000000000a','audio','Audio'), ('d0000000-0000-4000-8000-00000000000b','video','Video');
insert into public.av_positions (id, department_id, import_key, title, acronym, overview) values
 ('d1000000-0000-4000-8000-00000000000a','d0000000-0000-4000-8000-00000000000a','a1','Audio Engineer','A1','Runs audio'),
 ('d1000000-0000-4000-8000-00000000000b','d0000000-0000-4000-8000-00000000000b','v1','Video Engineer','V1','Runs video');
