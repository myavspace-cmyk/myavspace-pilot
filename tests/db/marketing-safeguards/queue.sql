-- Queue: a plain announcement, a designed newsletter and its test, a non-Communications email, a later plain email,
-- a second design, and a design for a member who opted out.
truncate public.email_outbox, public.comm_deliveries restart identity cascade;
delete from public.comm_messages where id::text like '10000000-%';
insert into public.comm_messages (id, name, subject, category, channels, body) values
  ('10000000-0000-0000-0000-000000000001', 'p', 'Plain', 'marketing', array['email'], 'Hi {{first_name}}'),
  ('10000000-0000-0000-0000-000000000002', 'd', 'Design', 'marketing', array['email'], pg_temp.design()),
  ('10000000-0000-0000-0000-000000000003', 'd2', 'Design 2', 'marketing', array['email'], pg_temp.design());
insert into public.comm_deliveries (id, message_id, user_id, channel, status, is_test) values
  (1, '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'email', 'held', false),
  (2, '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'email', 'held', true),
  (3, '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'email', 'held', false),
  (4, '10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'email', 'held', false),
  (5, '10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'email', 'held', false),
  (6, '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'email', 'held', false);
insert into public.email_outbox (idem_key, type_key, user_id, to_email, comm_delivery_id) values
  ('design', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test', 1),
  ('design_test', 'announcement', '00000000-0000-0000-0000-00000000000a', 'admin-a@example.test', 2),
  ('plain', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test', 3);
insert into public.email_outbox (idem_key, type_key, user_id, to_email) values ('shift', 'shift_offer', '00000000-0000-0000-0000-000000000001', 'member1@example.test');
insert into public.email_outbox (idem_key, type_key, user_id, to_email, comm_delivery_id) values
  ('later', 'announcement', '00000000-0000-0000-0000-00000000000a', 'admin-a@example.test', 6),
  ('design2', 'announcement', '00000000-0000-0000-0000-000000000001', 'member1@example.test', 4),
  ('optout', 'announcement', '00000000-0000-0000-0000-00000000000b', 'admin-b@example.test', 5);
select set_config('test.optout', '00000000-0000-0000-0000-00000000000b', false);
