-- Extra stand-ins on top of ../marketing-safeguards/stubs.sql: alerts, audit, vault, the remaining email_types columns, and a
-- comm_send that does what the real send + delivery trigger do for email (one held delivery and one queued outbox row per
-- recipient, idempotency key 'c:<delivery>', Service -> service_message, otherwise announcement).
create table public.security_alerts (id bigserial primary key, kind text not null, user_id uuid, email text, detail text, at timestamptz not null default now(), ack_at timestamptz);
drop function public.security_alert(text,uuid,text,text);
create function public.security_alert(p_kind text, p_user uuid, p_email text, p_detail text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.security_alerts where kind = p_kind and coalesce(email, '') = coalesce(lower(p_email), '')
                 and at > now() - interval '15 minutes') then
    insert into public.security_alerts (kind, user_id, email, detail) values (p_kind, p_user, lower(p_email), p_detail);
  end if;
end $$;
create table public.test_audit (action text, before jsonb, after jsonb, admin uuid);
create function public.admin_audit_write(p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb, p_reason text) returns void
language sql as $$ insert into public.test_audit values (p_action, p_before, p_after, auth.uid()) $$;
create schema vault; create table vault.secrets (name text);
alter table public.email_types add column label text, add column description text, add column recipients text,
  add column managed_by text not null default 'app', add column sort int not null default 100, add column updated_at timestamptz not null default now();
insert into public.email_types (key, category) values ('sales_outreach', 'announcement');
create or replace function public.comm_send(p_id uuid) returns int language plpgsql as $$
declare m public.comm_messages; u record; did bigint; n int := 0;
begin
  select * into m from public.comm_messages where id = p_id;
  for u in select * from public.comm_audience(m.audience) loop
    if 'email' = any(m.channels) then
      insert into public.comm_deliveries (message_id, user_id, channel, status) values (p_id, u.user_id, 'email', 'held') returning id into did;
      insert into public.email_outbox (idem_key, type_key, user_id, to_email, comm_delivery_id, vars)
      values ('c:' || did, case when m.category = 'service' then 'service_message' else 'announcement' end, u.user_id, u.email, did, '{"is_test": false}');
      n := n + 1;
    end if;
  end loop;
  update public.comm_messages set status = 'sent', sent_at = now() where id = p_id;
  return n;
end $$;
alter table public.email_outbox add column last_error text, add column sent_at timestamptz, add column provider_id text, add column created_at timestamptz not null default now();
