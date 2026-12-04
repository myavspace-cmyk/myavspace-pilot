-- Removes the Phase 2a check's fictional data (staging only).
delete from public.crew_invoices where user_id in (select id from auth.users where email like 'qa.%@example.com');
delete from public.events where id in ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2');
delete from public.notifications where user_id in (select id from auth.users where email like 'qa.%@example.com');
delete from public.labor_roster where user_id in (select id from auth.users where email like 'qa.%@example.com');
delete from public.memberships where user_id in (select id from auth.users where email like 'qa.%@example.com');
delete from public.profiles where email like 'qa.%@example.com';
delete from auth.users where email like 'qa.%@example.com';
delete from public.pilot_invites where email like 'qa.%@example.com';
delete from public.orgs where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c2');
