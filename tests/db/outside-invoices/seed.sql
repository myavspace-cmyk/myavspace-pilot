-- F freelancer, G another freelancer, S in-house staff only, X no roster (company office or anyone else).
insert into auth.users values ('00000000-0000-0000-0000-0000000000f1','f@example.com',null),('00000000-0000-0000-0000-0000000000f2','g@example.com',null),
  ('00000000-0000-0000-0000-0000000000f3','s@example.com',null),('00000000-0000-0000-0000-0000000000f4','x@example.com',null);
insert into public.profiles values ('00000000-0000-0000-0000-0000000000f1','Fran Tech');
insert into public.labor_roster values ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000f1',false),
  ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000f2',false),('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000f3',true);
