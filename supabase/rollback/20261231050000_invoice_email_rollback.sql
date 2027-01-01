-- Rollback for 20261231050000_invoice_email.sql. Turns off every invoice link, drops queued invoice emails, and puts
-- email_fill and email_claim back exactly as they were. Sent emails stay in the outbox history.
begin;
create or replace function public.email_claim(p_limit int default 20, p_caps text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare held int := 0; addr boolean; r public.email_outbox; t public.email_types; m public.comm_messages; out jsonb := '[]'; s jsonb; first text; tok text; subj text; body text; btn text; lnk text;
begin
  if coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none') = 'none' then return out; end if;
  -- Held Marketing emails don't expire: they wait for an admin to resume them (or decide not to send them).
  update public.email_outbox set status = 'skipped', skip_reason = 'Expired before it could be sent', updated_at = now()
    where status = 'queued' and expires_at < now() and skip_reason is distinct from public.email_hold_reason();
  -- A worker that died mid-send: try again with the same idempotency key (the provider drops the repeat if the first one went out).
  update public.email_outbox set status = 'queued', locked_at = null, updated_at = now() where status = 'sending' and locked_at < now() - interval '10 minutes';
  select jsonb_object_agg(key, value) into s from public.pilot_settings where key in ('platform_name','mailing_address','support_email','website_url');
  -- Send-time postal address check for every Marketing email (scheduled campaigns included). Read once, together with the
  -- footer settings, so an email is only claimed with the same address its footer will show.
  addr := coalesce(trim(s ->> 'mailing_address'), '') <> '';
  if not addr then
    with h as (
      update public.email_outbox o set next_attempt_at = 'infinity', skip_reason = public.email_hold_reason(), updated_at = now()
      from public.email_types et
      where et.key = o.type_key and et.category = 'announcement' and o.status = 'queued' and o.next_attempt_at <= now()
        and not coalesce((o.vars ->> 'is_test')::boolean, false)
      returning 1)
    select count(*) into held from h;
  end if;
  -- P1: a designed newsletter is handed only to a worker that says it can render it ('marketing_design_v1').
  -- Anything else (an older worker, or one rolled back) leaves it queued and still gets every other email.
  for r in select * from public.email_outbox o where o.status = 'queued' and o.next_attempt_at <= now()
        and (coalesce(p_caps, '{}') @> array['marketing_design_v1'] or o.comm_delivery_id is null or not exists (
          select 1 from public.comm_deliveries d join public.comm_messages m3 on m3.id = d.message_id
          where d.id = o.comm_delivery_id and public.comm_is_design(m3.body)))
      order by o.id
      limit least(greatest(coalesce(p_limit, 20), 1), 100) for update skip locked loop
    select * into t from public.email_types where key = r.type_key;
    if not t.enabled or (r.user_id is not null and not public.email_allowed(r.user_id, t.category)) then
      update public.email_outbox set status = 'skipped', updated_at = now(),
        skip_reason = case when not t.enabled then 'This email type is turned off' else 'Member turned this email off' end where id = r.id;
      continue;
    end if;
    -- Same rule for a row that became due while this claim was running.
    if not addr and t.category = 'announcement' and not coalesce((r.vars ->> 'is_test')::boolean, false) then
      update public.email_outbox set next_attempt_at = 'infinity', skip_reason = public.email_hold_reason(), updated_at = now() where id = r.id;
      held := held + 1; continue;
    end if;
    first := split_part(coalesce(nullif((select full_name from public.profiles where id = r.user_id), ''), 'there'), ' ', 1);
    tok := null;
    if t.category in ('reminder','announcement') and r.user_id is not null then
      insert into public.comm_prefs (user_id) values (r.user_id) on conflict (user_id) do nothing;
      select unsub_token into tok from public.comm_prefs where user_id = r.user_id;
    end if;
    if r.comm_delivery_id is not null then
      select m2.* into m from public.comm_deliveries d join public.comm_messages m2 on m2.id = d.message_id where d.id = r.comm_delivery_id;
      if m.id is null then
        update public.email_outbox set status = 'skipped', skip_reason = 'Message no longer exists', updated_at = now() where id = r.id; continue;
      end if;
      subj := case when coalesce((r.vars ->> 'is_test')::boolean, false) then '[Test] ' else '' end || m.subject;
      body := replace(coalesce(m.body, ''), '{{first_name}}', first);
      btn := coalesce(m.link_label, 'Open MyAVSpace'); lnk := coalesce(m.link_url, '/messages');
    else
      subj := public.email_fill(t.subject, r.vars, first, s); body := public.email_fill(t.body, r.vars, first, s);
      btn := t.button_label; lnk := coalesce(r.vars ->> 'link', '/notifications');
    end if;
    update public.email_outbox set status = 'sending', locked_at = now(), attempts = attempts + 1, subject = left(subj, 200), updated_at = now() where id = r.id;
    out := out || jsonb_build_array(jsonb_build_object('id', r.id, 'key', r.idem_key, 'to', r.to_email, 'type', r.type_key, 'category', t.category,
      'subject', subj, 'body', body, 'button', btn, 'link', lnk, 'unsub_token', tok,
      'unsub_cat', case t.category when 'reminder' then 'reminders' when 'announcement' then 'announcements' end, 'settings', coalesce(s, '{}')));
  end loop;
  if held > 0 then
    perform public.security_alert('marketing_email_held', null, null, held || ' Marketing email(s) held because the mailing address is missing. '
      || 'Add it in Admin → Settings, then resume them in Admin → Email.');
  end if;
  return out;
end $$;

create or replace function public.email_fill(p_text text, p_vars jsonb, p_first text, p_settings jsonb) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(p_text, ''),
    '{{title}}', coalesce(p_vars ->> 'title', '')), '{{first_name}}', coalesce(p_first, 'there')),
    '{{platform}}', coalesce(nullif(p_settings ->> 'platform_name', ''), 'MyAVSpace')),
    '{{inviter}}', coalesce(p_vars ->> 'inviter', 'A company')), '{{org}}', coalesce(p_vars ->> 'org', 'their company')) $$;

drop function if exists public.invoice_share_view(text);
drop function if exists public.invoice_share_revoke(uuid);
drop function if exists public.invoice_shares_list(text, uuid);
drop function if exists public.invoice_share_send(text, uuid, text);
drop function if exists public.invoice_share_doc(text, uuid);
drop function if exists public.invoice_share_sender_ok(text, uuid);
drop table if exists public.invoice_shares;
update public.email_outbox set status = 'skipped', skip_reason = 'Invoice email removed', updated_at = now() where type_key = 'invoice_share' and status in ('queued','sending');
-- The email type stays only if emails of it were already queued or sent (the outbox keeps that history).
delete from public.email_types et where et.key = 'invoice_share' and not exists (select 1 from public.email_outbox o where o.type_key = et.key);
commit;
