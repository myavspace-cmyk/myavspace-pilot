-- Accounts: P production office, T in-house tech at P's company, L labor office, C crew member, K client (planner), X outsider.
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1','prod@example.com',null),('00000000-0000-0000-0000-0000000000a2','tech@example.com',null),
  ('00000000-0000-0000-0000-0000000000a3','labor@example.com',null),('00000000-0000-0000-0000-0000000000a4','crew@example.com',null),
  ('00000000-0000-0000-0000-0000000000a5','client@example.com',null),('00000000-0000-0000-0000-0000000000a6','x@example.com',null);
insert into public.orgs values ('10000000-0000-0000-0000-000000000001','Acme Production'),('10000000-0000-0000-0000-000000000002','Bright Events'),('10000000-0000-0000-0000-000000000003','Crew Co');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a4','Sam Tech');
insert into public.members values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1',false),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2',true),
  ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a3',false),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a5',false);
insert into public.events values ('20000000-0000-0000-0000-000000000001','NYE Gala','2026-12-31','2026-12-31','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001');
insert into public.invoices (id,event_id,number,kind,lines,subtotal,tax_rate,total,due_date,notes,status,sent_at) values
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','INV-1042','deposit','[{"label":"A1","qty":2,"rate":650}]',1300,7,1391,'2027-01-15','Net 15','sent','2026-12-31 20:00+00'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','INV-1043','final','[]',0,0,0,null,null,'draft',null);
insert into public.labor_invoices (id,number,event_id,labor_org,production_org,lines,total,due_date,status,paid_note) values
  ('40000000-0000-0000-0000-000000000001','LI-7','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','[]',300,'2027-01-30','sent','check #88');
insert into public.crew_invoices (id,number,user_id,labor_org,lines,total,status) values
  ('50000000-0000-0000-0000-000000000001','CI-3','00000000-0000-0000-0000-0000000000a4','10000000-0000-0000-0000-000000000003','[]',320,'sent');
