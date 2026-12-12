-- ws_target_orgs: record -> owning company on the acting side, filtered to the caller's memberships (local throwaway DB).
\set ON_ERROR_STOP 1
create table public.kits (id uuid primary key, org_id uuid); create table public.tasks (id uuid primary key, org_id uuid);
create table public.posts (id uuid primary key, org_id uuid); create table public.jobs (id uuid primary key, org_id uuid);
create table public.classes (id uuid primary key, org_id uuid); create table public.gigs (id uuid primary key, labor_org uuid);
create table public.crew_invoices (id uuid primary key, labor_org uuid); create table public.evaluation_requests (id uuid primary key, org_id uuid);
create table public.rental_requests (id uuid primary key, renter_org uuid); create table public.rental_offers (id uuid primary key, request_id uuid, vendor_org uuid);
create table public.labor_invoices (id uuid primary key, labor_org uuid, production_org uuid);
create table public.briefs (id uuid primary key, planner_org uuid); create table public.quote_requests (id uuid primary key, brief_id uuid, production_org uuid);
create table public.quotes (id uuid primary key, event_id uuid); create table public.change_requests (id uuid primary key, event_id uuid);
create table public.invoices (id uuid primary key, event_id uuid); create table public.gear_sections (id uuid primary key, event_id uuid);
create table public.gear_lines (id uuid primary key, event_id uuid);
\set U '00000000-0000-0000-0000-0000000000a1'
\set OTHER '00000000-0000-0000-0000-0000000000a2'
-- U is a member of production A and labor B; not of production C or planner P.
insert into auth.users values (:'U'), (:'OTHER');
insert into public.orgs values ('00000000-0000-0000-0000-00000000000a','A','production'),('00000000-0000-0000-0000-00000000000b','B','labor'),
  ('00000000-0000-0000-0000-00000000000c','C','production'),('00000000-0000-0000-0000-00000000000f','P','planner');
insert into public.memberships values ('00000000-0000-0000-0000-00000000000a',:'U','admin',null),('00000000-0000-0000-0000-00000000000b',:'U','admin',null);
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
\set P '00000000-0000-0000-0000-00000000000f'
insert into public.kits values ('10000000-0000-0000-0000-000000000001', :'A'), ('10000000-0000-0000-0000-000000000002', :'C');
insert into public.labor_invoices values ('20000000-0000-0000-0000-000000000001', :'B', :'A');
insert into public.rental_requests values ('30000000-0000-0000-0000-000000000001', :'A');
insert into public.rental_offers values ('30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', :'B');
insert into public.briefs values ('40000000-0000-0000-0000-000000000001', :'P');
insert into public.quote_requests values ('40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', :'A');
insert into public.events values ('50000000-0000-0000-0000-000000000001','Show', current_date, current_date, :'P', :'C');
insert into public.staffing_requests (id, event_id, labor_org) values ('50000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001', :'B');
insert into public.offers (id, request_id, event_id, freelancer_id, status) values
  ('50000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001', :'U', 'confirmed'),
  ('50000000-0000-0000-0000-000000000004','50000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001', :'OTHER', 'confirmed');
insert into public.quotes values ('50000000-0000-0000-0000-000000000005','50000000-0000-0000-0000-000000000001');
create function pg_temp.t(k text, i text) returns text language sql as $$ select coalesce(array_to_string(public.ws_target_orgs(k, i::uuid), ','), '') $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c then raise notice 'PASS %', m; else raise exception 'FAIL %', m; end if; end $$;
begin; select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', :'U')::text, true);
select pg_temp.ok(pg_temp.t('kit','10000000-0000-0000-0000-000000000001') = :'A', 'kit of own company A -> A');
select pg_temp.ok(pg_temp.t('kit','10000000-0000-0000-0000-000000000002') = '', 'kit of non-member company C -> nothing (no leak)');
select pg_temp.ok(pg_temp.t('labor_invoice_labor','20000000-0000-0000-0000-000000000001') = :'B', 'labor invoice, labor side -> B');
select pg_temp.ok(pg_temp.t('labor_invoice_production','20000000-0000-0000-0000-000000000001') = :'A', 'labor invoice, production side -> A (two-company member gets the acting side only)');
select pg_temp.ok(pg_temp.t('rental_offer_vendor','30000000-0000-0000-0000-000000000002') = :'B' and pg_temp.t('rental_offer_renter','30000000-0000-0000-0000-000000000002') = :'A', 'rental offer: vendor B, renter A');
select pg_temp.ok(pg_temp.t('quote_request_production','40000000-0000-0000-0000-000000000002') = :'A' and pg_temp.t('quote_request_planner','40000000-0000-0000-0000-000000000002') = '', 'quote request: production A; planner side not a membership');
select pg_temp.ok(pg_temp.t('quote','50000000-0000-0000-0000-000000000005') = :'B', 'show-scoped record -> only the caller''s company involved in the show (B)');
select pg_temp.ok(pg_temp.t('assignment','50000000-0000-0000-0000-000000000003') = :'B', 'assignment: own offer -> staffing labor company');
select pg_temp.ok(pg_temp.t('assignment','50000000-0000-0000-0000-000000000004') = '', 'assignment: someone else''s offer -> nothing');
select pg_temp.ok(pg_temp.t('kit','99999999-0000-0000-0000-000000000000') = '', 'missing record -> nothing');
commit;
begin; select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', :'U')::text, true);
do $$ begin perform public.ws_target_orgs('nope', gen_random_uuid()); raise exception 'FAIL unknown kind accepted'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS unknown kind rejected'; end $$;
rollback;
delete from public.memberships where org_id = :'B' and user_id = :'U';
begin; select set_config('role','authenticated',true), set_config('request.jwt.claims', json_build_object('sub', :'U')::text, true);
select pg_temp.ok(pg_temp.t('labor_invoice_labor','20000000-0000-0000-0000-000000000001') = '', 'revoked membership -> nothing');
commit;
begin; set local role anon;
do $$ begin perform public.ws_target_orgs('kit', gen_random_uuid()); raise exception 'FAIL anon executed'; exception when insufficient_privilege then raise notice 'PASS anon has no execute'; end $$;
rollback;
