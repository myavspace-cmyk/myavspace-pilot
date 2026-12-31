-- Send-time mailing address safeguard for every Marketing email (owner request on Issue #12, 2026-12-31). Needs approval.
-- Stacks on 20261231020000_marketing_design_safeguards (PR #194), which checks the address at submit and approval. This one
-- checks again at the moment each email leaves the queue, so a scheduled campaign, a retry, or an approved send whose
-- address was removed afterwards can't go out without the postal address (CAN-SPAM).
--
-- While Admin > Settings has no mailing address (missing or blank):
--   * Marketing emails (email type category 'announcement') that come due stay queued, marked held, and do not expire.
--     Tests an admin sends to themself are not held (same as the submit rule).
--   * Admins get one dashboard alert per batch (security_alert, at most one per 15 minutes).
--   * Every other email (security, service, transaction, reminders) is sent as usual.
-- Once the address is back, an admin resumes them in Admin > Email (Communications permission, fresh sign-in, and the
-- number of held emails typed to confirm), or chooses not to send them. Resuming re-queues the same rows with the same
-- idempotency keys, so nothing is duplicated, and the claim re-checks consent (unsubscribes during the hold are respected).
-- No table changes: the hold uses email_outbox's existing status, next_attempt_at and skip_reason.

create table public.rollback_marketing_send_hold (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_marketing_send_hold enable row level security;
revoke all on public.rollback_marketing_send_hold from public, anon, authenticated;
insert into public.rollback_marketing_send_hold (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.oid in ('public.email_claim(integer,text[])'::regprocedure, 'public.admin_email_overview()'::regprocedure);

create function public.email_hold_reason() returns text language sql immutable set search_path = '' as $$
  select 'Held: no mailing address. Add it in Admin → Settings, then resume.'::text $$;

-- ---------- the claim (same as 20261231020000, plus the hold) ----------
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

-- ---------- admin overview (same as 20261208161342, plus the held count) ----------
create or replace function public.admin_email_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require('communications');
  return jsonb_build_object(
    'provider', coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none'),
    'worker_configured', (select count(*) = 2 from vault.secrets where name in ('email_worker_url','email_worker_secret')),
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.email_outbox where created_at > now() - interval '7 days' group by status) x), '{}'),
    'waiting', (select count(*) from public.email_outbox where status = 'queued'),
    'held_marketing', (select count(*) from public.email_outbox where status = 'queued' and skip_reason = public.email_hold_reason()),
    'mailing_address_set', coalesce(trim((select value from public.pilot_settings where key = 'mailing_address')), '') <> '',
    'failed_24h', (select count(*) from public.email_outbox where status = 'failed' and updated_at > now() - interval '24 hours'),
    'last_sent', (select max(sent_at) from public.email_outbox),
    'types', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'description', t.description, 'category', t.category,
        'recipients', t.recipients, 'managed_by', t.managed_by, 'enabled', t.enabled, 'subject', t.subject, 'body', t.body, 'button_label', t.button_label,
        'updated_at', t.updated_at, 'sent_7d', (select count(*) from public.email_outbox o where o.type_key = t.key and o.status = 'sent' and o.created_at > now() - interval '7 days'))
      order by t.sort, t.key) from public.email_types t), '[]'));
end $$;

-- ---------- resume / don't send ----------
create function public.admin_email_resume_held(p_confirm int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.admin_require_fresh('communications');
  if coalesce(trim((select value from public.pilot_settings where key = 'mailing_address')), '') = '' then
    raise exception 'Add the mailing address in Admin → Settings first.'; end if;
  select count(*) into n from public.email_outbox where status = 'queued' and skip_reason = public.email_hold_reason();
  if n = 0 then raise exception 'No held Marketing emails'; end if;
  if p_confirm is distinct from n then raise exception 'Type the number of held emails (%) to confirm', n; end if;
  update public.email_outbox set next_attempt_at = now(), skip_reason = null, expires_at = greatest(expires_at, now() + interval '1 day'), updated_at = now()
    where status = 'queued' and skip_reason = public.email_hold_reason();
  perform public.admin_audit_write('resume held marketing emails', 'email_outbox', null, jsonb_build_object('held', n), jsonb_build_object('resumed', n), null);
  return n;
end $$;

create function public.admin_email_discard_held(p_confirm int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.admin_require_fresh('communications');
  select count(*) into n from public.email_outbox where status = 'queued' and skip_reason = public.email_hold_reason();
  if n = 0 then raise exception 'No held Marketing emails'; end if;
  if p_confirm is distinct from n then raise exception 'Type the number of held emails (%) to confirm', n; end if;
  update public.email_outbox set status = 'skipped', skip_reason = 'Not sent: held for a missing mailing address, then cancelled by an admin', updated_at = now()
    where status = 'queued' and skip_reason = public.email_hold_reason();
  perform public.admin_audit_write('discard held marketing emails', 'email_outbox', null, jsonb_build_object('held', n), jsonb_build_object('discarded', n), null);
  return n;
end $$;

-- ---------- grants ----------
revoke execute on function public.email_hold_reason(), public.email_claim(integer,text[]),
  public.admin_email_resume_held(integer), public.admin_email_discard_held(integer) from public, anon, authenticated;
grant execute on function public.email_claim(integer,text[]) to service_role;
grant execute on function public.admin_email_resume_held(integer), public.admin_email_discard_held(integer) to authenticated;
