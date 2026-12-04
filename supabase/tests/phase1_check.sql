-- Phase 1 check (1a-1d): internal labor, split staffing, per-provider visibility, hand-back.
-- Runs as each fictional user by setting the JWT claims. Staging only; run phase1_cleanup.sql afterward.
create temp table t_results (n serial, name text, ok boolean, detail text);
grant all on t_results to authenticated; grant usage on sequence t_results_n_seq to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into t_results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail);
$$;

-- fictional companies
insert into public.orgs (id, name, kind) values
 ('00000000-0000-0000-0000-0000000000a1', 'QA Planner Co', 'planner'),
 ('00000000-0000-0000-0000-0000000000b1', 'QA Production Co', 'production'),
 ('00000000-0000-0000-0000-0000000000c1', 'QA Labor One', 'labor'),
 ('00000000-0000-0000-0000-0000000000c2', 'QA Labor Two', 'labor');

-- fictional people: invites first (the invite gate checks them), then accounts
insert into public.pilot_invites (email, full_name, org_id, role, freelancer_of) values
 ('qa.planner@example.com', 'QA Planner', '00000000-0000-0000-0000-0000000000a1', 'admin', null),
 ('qa.prodadmin@example.com', 'QA Prod Admin', '00000000-0000-0000-0000-0000000000b1', 'admin', null),
 ('qa.laborcoord@example.com', 'QA Labor Coordinator', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.prodmember@example.com', 'QA Prod Member', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.teammember@example.com', 'QA Team Member', '00000000-0000-0000-0000-0000000000b1', 'member', null),
 ('qa.out1@example.com', 'QA Outside One', '00000000-0000-0000-0000-0000000000c1', 'admin', null),
 ('qa.out2@example.com', 'QA Outside Two', '00000000-0000-0000-0000-0000000000c2', 'admin', null),
 ('qa.free1@example.com', 'QA Freelancer One', null, 'member', '00000000-0000-0000-0000-0000000000c1'),
 ('qa.free2@example.com', 'QA Freelancer Two', null, 'member', '00000000-0000-0000-0000-0000000000c2');
insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, json_build_object('full_name', u.email)::jsonb, now(), now()
from (values
 ('00000000-0000-0000-0000-000000000001'::uuid, 'qa.planner@example.com'),
 ('00000000-0000-0000-0000-000000000002'::uuid, 'qa.prodadmin@example.com'),
 ('00000000-0000-0000-0000-000000000003'::uuid, 'qa.laborcoord@example.com'),
 ('00000000-0000-0000-0000-000000000004'::uuid, 'qa.prodmember@example.com'),
 ('00000000-0000-0000-0000-000000000005'::uuid, 'qa.teammember@example.com'),
 ('00000000-0000-0000-0000-000000000006'::uuid, 'qa.out1@example.com'),
 ('00000000-0000-0000-0000-000000000007'::uuid, 'qa.out2@example.com'),
 ('00000000-0000-0000-0000-000000000008'::uuid, 'qa.free1@example.com'),
 ('00000000-0000-0000-0000-000000000009'::uuid, 'qa.free2@example.com')) u(id, email);
insert into public.profiles (id, full_name, email) select id, email, email from auth.users where email like 'qa.%@example.com' on conflict (id) do nothing;
insert into public.memberships (org_id, user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'admin'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000002', 'admin'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000003', 'member'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000004', 'member'),
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000005', 'member'),
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000006', 'admin'),
 ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000007', 'admin')
on conflict do nothing;
insert into public.labor_roster (labor_org, user_id) values
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000008'),
 ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000009')
on conflict do nothing;

insert into public.events (id, name, venue, city, start_date, end_date, planner_org, production_org, status) values
 ('00000000-0000-0000-0000-0000000000e1', 'QA Split Show', 'QA Hall', 'Orlando, FL', current_date + 30, current_date + 31,
  '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'quoted');
insert into public.quotes (event_id, title, amount, status) values ('00000000-0000-0000-0000-0000000000e1', 'QA quote', 1000, 'approved');
insert into public.staffing_requests (id, event_id, position, work_date, call_time, hours, headcount) values
 ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1', 'A1 — Audio Engineer', current_date + 30, '08:00', 10, 3);

-- QA Freelancer One also freelances for the production company's own crew list
insert into public.labor_roster (labor_org, user_id, staff) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000008', false);
set role authenticated;
do $t$
declare ok boolean; n int; o_two uuid; o_ih uuid; v_ih uuid; v_inv uuid; D date := current_date + 30; v_internal uuid; v_out uuid; v_back uuid; o_team uuid; o_free uuid; msg text;
  P constant uuid := '00000000-0000-0000-0000-0000000000b1'; C1 constant uuid := '00000000-0000-0000-0000-0000000000c1'; C2 constant uuid := '00000000-0000-0000-0000-0000000000c2';
  E constant uuid := '00000000-0000-0000-0000-0000000000e1'; R constant uuid := '00000000-0000-0000-0000-0000000000f1';
begin
  -- set departments and team
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  perform public.set_member_department(P, '00000000-0000-0000-0000-000000000003', 'labor');
  perform public.add_team_member(P, '00000000-0000-0000-0000-000000000005');
  perform pg_temp.chk('Admin set Labor department and added a team member', true);

  -- an ordinary production member cannot route
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform public.split_staffing(R, P, 2); ok := false; exception when others then ok := true; msg := sqlerrm; end;
  perform pg_temp.chk('Ordinary production member cannot split or route', ok, msg);

  -- labor coordinator keeps 2 internally and sends 1 to Labor One
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  v_internal := public.split_staffing(R, P, 2);
  perform pg_temp.chk('Coordinator split 2 of 3 to the internal team', v_internal <> R and (select headcount from public.staffing_requests where id = R) = 1
    and (select headcount from public.staffing_requests where id = v_internal) = 2);
  v_out := public.split_staffing(R, C1, 1);
  perform pg_temp.chk('Remaining 1 routed whole to Labor One (same row)', v_out = R and (select labor_org from public.staffing_requests where id = R) = C1);
  begin perform public.split_staffing(v_internal, C2, 1); ok := false; exception when others then ok := true; end;
  perform pg_temp.chk('A share already sent cannot be split again', ok);

  -- internal offer: coordinator yes, ordinary member no
  o_team := public.send_offer(v_internal, '00000000-0000-0000-0000-000000000005', 30);
  perform pg_temp.chk('Coordinator offered work to a team member', o_team is not null);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform public.send_offer(v_internal, '00000000-0000-0000-0000-000000000005', 31); ok := false; exception when others then ok := true; end;
  perform pg_temp.chk('Ordinary production member cannot send internal offers', ok);
  select count(*) into n from public.offer_pay; 
  perform pg_temp.chk('Ordinary production member cannot see internal pay', n = 0, n::text);

  -- outside provider: sees only its share, sends its own offer
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  perform pg_temp.chk('Labor One is on the show as labor', public.event_role(E) = 'labor');
  select count(*) into n from public.staffing_requests where event_id = E;
  perform pg_temp.chk('Labor One sees only its own share', n = 1, n::text);
  o_free := public.send_offer(R, '00000000-0000-0000-0000-000000000008', 40);
  select count(*) into n from public.offers where event_id = E;
  perform pg_temp.chk('Labor One sees only its own offers', n = 1, n::text);
  select count(*) into n from public.offer_pay;
  perform pg_temp.chk('Labor One sees only its own crew pay', n = 1, n::text);
  select count(*) into n from public.event_crew_contacts(E);
  perform pg_temp.chk('Labor One sees only its own crew phone numbers', n = 1, n::text);
  begin perform public.send_offer(v_internal, '00000000-0000-0000-0000-000000000008', 40); ok := false; exception when others then ok := true; end;
  perform pg_temp.chk('Labor One cannot offer on the internal share', ok);

  -- Labor Two is not on the show yet
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  perform pg_temp.chk('Labor Two cannot see the show yet', public.event_role(E) is null);

  -- coordinator sees everything, including both pays
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from public.offers where event_id = E;
  perform pg_temp.chk('Coordinator sees all offers on the show', n = 2, n::text);
  select count(*) into n from public.offer_pay;
  perform pg_temp.chk('Coordinator sees internal pay (outside pay stays with the provider)', n = 1, n::text);

  -- planner sees no crew offers
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000001');
  select count(*) into n from public.offers;
  perform pg_temp.chk('Planner sees no crew offers', n = 0, n::text);

  -- hand-back: blocked while someone is offered; allowed after they decline
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  begin perform public.release_staffing(R, 1, 'No A1 free'); ok := false; exception when others then ok := true; msg := sqlerrm; end;
  perform pg_temp.chk('Cannot hand back people already offered', ok, msg);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000008');
  perform public.respond_offer(o_free, false);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  v_back := public.release_staffing(R, 1, 'No A1 free');
  perform pg_temp.chk('Labor One handed the share back', v_back = R);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform pg_temp.chk('Returned share is a draft again, marked as from Labor One',
    (select status = 'draft' and labor_org is null and returned_by_org = C1 from public.staffing_requests where id = R));
  select count(*) into n from public.notifications where kind = 'staffing_returned' and user_id = '00000000-0000-0000-0000-000000000003';
  perform pg_temp.chk('Coordinator was notified about the hand-back', n = 1, n::text);

  -- re-route to Labor Two
  perform public.route_staffing(R, C2);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  perform pg_temp.chk('Labor Two now sees the show', public.event_role(E) = 'labor');
  select count(*) into n from public.staffing_requests where event_id = E;
  perform pg_temp.chk('Labor Two sees only its share', n = 1, n::text);
  select count(*) into n from public.offers where event_id = E;
  perform pg_temp.chk('Labor Two cannot see Labor One''s old offer', n = 0, n::text);
  select count(*) into n from public.offer_pay;
  perform pg_temp.chk('Labor Two cannot see Labor One''s pay rate', n = 0, n::text);
  select count(*) into n from public.action_items() where kind = 'staff';
  perform pg_temp.chk('Labor Two has "Send an offer" on its to-do list', n = 1, n::text);
  select count(*) into n from public.activity where event_id = E and detail like '%QA Labor One%';
  perform pg_temp.chk('Labor Two can''t see what Labor One was sent in show activity', n = 0, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  perform pg_temp.chk('Labor One dropped off the show after handing everything back', public.event_role(E) is null);
  select count(*) into n from public.action_items() where kind = 'staff';
  perform pg_temp.chk('Labor One has nothing left to staff', n = 0, n::text);
  -- notices: in-house and hand-back notices reach coordinators, not every production member
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-000000000004' and kind in ('staffing', 'staffing_returned');
  perform pg_temp.chk('Ordinary production member gets no staffing notices', n = 0, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000002');
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-000000000002' and kind = 'staffing' and title like 'In-house staffing:%';
  perform pg_temp.chk('Admin (a coordinator) was told about the in-house share', n = 1, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-000000000006' and kind = 'staffing';
  perform pg_temp.chk('Labor One was told about its request', n = 1, n::text);

  -- partial hand-back: internal team keeps 1 of its 2
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  v_back := public.release_staffing(v_internal, 1, 'Only one tech free');
  perform pg_temp.chk('Internal team handed back 1 of 2; offered person stays',
    (select headcount from public.staffing_requests where id = v_internal) = 1
    and (select headcount from public.staffing_requests where id = v_back) = 1
    and (select status from public.staffing_requests where id = v_back) = 'draft');
  select count(*) into n from public.action_items() where kind = 'route' and title like 'Resend handed-back spots:%';
  perform pg_temp.chk('Coordinator has "Resend handed-back spots" on the to-do list', n >= 1, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  select count(*) into n from public.action_items() where kind = 'route';
  perform pg_temp.chk('Ordinary production member has no staffing to-dos', n = 0, n::text);
  -- 1d: roster and check-in with two teams on the show (in-house + Labor Two)
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  perform public.respond_offer(o_team, true);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  o_two := public.send_offer(R, '00000000-0000-0000-0000-000000000009', 40);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000009');
  perform public.respond_offer(o_two, true);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform pg_temp.chk('Roster labels in-house crew as "In-house team"',
    (select team = 'In-house team' and team_org = P from public.event_roster(E) where offer_id = o_team));
  perform pg_temp.chk('Roster labels outside crew with their company',
    (select team = 'QA Labor Two' and team_org = C2 from public.event_roster(E) where offer_id = o_two));
  select count(*) into n from public.checkin_scopes(E) where scope_org = P;
  perform pg_temp.chk('In-house crew are not listed twice at check-in', n = 1, n::text);
  perform pg_temp.chk('Labor coordinator can assign the Production Lead',
    (select can_assign from public.checkin_scopes(E) where scope_org = P));
  select count(*) into n from public.lead_candidates(E, D, P);
  perform pg_temp.chk('Coordinator gets a list of lead candidates', n >= 1, n::text);
  perform public.assign_lead(E, D, P, '00000000-0000-0000-0000-000000000005');
  perform pg_temp.chk('Coordinator assigned the Production Lead',
    (select lead_user = '00000000-0000-0000-0000-000000000005' from public.checkin_scopes(E) where scope_org = P));
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  begin perform public.assign_lead(E, D, P, '00000000-0000-0000-0000-000000000004'); ok := false; exception when others then ok := true; msg := sqlerrm; end;
  perform pg_temp.chk('Ordinary production member cannot assign a lead', ok, msg);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  select count(*) into n from public.event_roster(E);
  perform pg_temp.chk('Labor Two sees only its own crew on the roster', n = 1 and (select team_org from public.event_roster(E)) = C2, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000009');
  select count(*) into n from public.event_roster(E);
  perform pg_temp.chk('Freelancer sees only themselves on the roster', n = 1 and (select offer_id from public.event_roster(E)) = o_two, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  select count(*) into n from public.event_roster(E);
  perform pg_temp.chk('In-house technician sees only themselves on the roster', n = 1 and (select offer_id from public.event_roster(E)) = o_team, n::text);
  select count(*) into n from public.event_crew_contacts(E);
  perform pg_temp.chk('In-house technician sees no crew phone numbers', n = 0, n::text);
  begin perform public.create_staffing_request(E, 'QA Stagehand', D, '08:00', 8, 1); ok := false; exception when others then ok := true; msg := sqlerrm; end;
  perform pg_temp.chk('In-house technician cannot add a position', ok, msg);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  perform pg_temp.chk('Production office staff can add a position', public.create_staffing_request(E, 'QA Stagehand', D, '08:00', 8, 1) is not null);
  select count(*) into n from public.event_roster(E);
  perform pg_temp.chk('Production office staff see every team', n = 2, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000007');
  select count(*) into n from public.checkin_scopes(E) where scope_org = C2 and scope_kind = 'labor';
  perform pg_temp.chk('Labor Two has its own Labor Lead slot and can assign it', n = 1 and (select can_assign from public.checkin_scopes(E) where scope_org = C2), n::text);
  perform pg_temp.chk('Labor Two cannot assign the Production Lead',
    not coalesce((select can_assign from public.checkin_scopes(E) where scope_org = P), false));
  -- 1d: crew invoices from an in-house freelancer reach production's admins and labor coordinators only
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  v_ih := public.split_staffing(v_back, P, 1);
  o_ih := public.send_offer(v_ih, '00000000-0000-0000-0000-000000000008', 35);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000008');
  perform public.respond_offer(o_ih, true);
  perform public.submit_hours(o_ih, '08:00', '18:00', 0, '');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  perform public.submit_hours(o_team, '08:00', '18:00', 0, '');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  perform public.review_hours(o_ih, true, '');
  perform public.review_hours(o_team, true, '');
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000008');
  v_inv := public.create_crew_invoice(array[o_ih], 'QA in-house invoice');
  perform pg_temp.chk('In-house freelancer billed the production company',
    (select labor_org = P and total = 350 from public.crew_invoices where id = v_inv));
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000005');
  select count(*) into n from public.billable_hours();
  perform pg_temp.chk('In-house team member (employee) has no shifts to invoice', n = 0, n::text);
  select count(*) into n from public.crew_invoices;
  perform pg_temp.chk('In-house technician cannot see crew invoices', n = 0, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000004');
  select count(*) into n from public.crew_invoices;
  perform pg_temp.chk('Ordinary production member cannot see crew invoices', n = 0, n::text);
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-000000000004' and kind = 'crew_invoice';
  perform pg_temp.chk('Ordinary production member is not notified about crew invoices', n = 0, n::text);
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000003');
  select count(*) into n from public.crew_invoices where labor_org = P;
  perform pg_temp.chk('Labor coordinator sees the in-house crew invoice', n = 1, n::text);
  select count(*) into n from public.notifications where user_id = '00000000-0000-0000-0000-000000000003' and kind = 'crew_invoice';
  perform pg_temp.chk('Labor coordinator was notified about the invoice', n = 1, n::text);
  select count(*) into n from public.crew_invoice_senders(P);
  perform pg_temp.chk('Labor coordinator sees who sent it', n = 1, n::text);
  perform public.set_crew_invoice(v_inv, 'paid', 'ACH QA');
  perform pg_temp.chk('Labor coordinator recorded it paid', (select status = 'paid' from public.crew_invoices where id = v_inv));
  perform pg_temp.as_user('00000000-0000-0000-0000-000000000006');
  select count(*) into n from public.crew_invoices;
  perform pg_temp.chk('Outside company cannot see the in-house invoice', n = 0, n::text);
end $t$;
reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t_results order by n;
