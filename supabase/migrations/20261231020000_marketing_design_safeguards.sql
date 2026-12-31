-- Marketing email designer safeguards (review of PR #188, proposals P1-P3 in PR #192). Owner approval needed before applying.
--
-- P1  Worker capability at claim time. email_claim gains p_caps; a designed newsletter is only handed to a worker that sends
--     'marketing_design_v1'. An older (or rolled-back) send-email worker calls email_claim(p_limit) as today, gets every other
--     email, and leaves designed ones queued instead of sending the encoded body as text.
-- P2  Design bodies are checked in the database, not just the app: Marketing category, email channel only, at most 19,000
--     characters. Checked when a message or template is saved, and again at submit and approval (covers older drafts).
-- P3  A Marketing email can't be submitted or approved while Admin > Settings has no mailing address (CAN-SPAM). Same rule
--     and wording as the app check in #192. Tests to yourself still work without it.
--
-- Unchanged: who can send (Communications permission, fresh sign-in, second admin above the threshold, recipient-count confirm),
-- consent (email_allowed at enqueue and claim), the unsubscribe token and links. No table or data changes.
-- Rollback: supabase/rollback/20261231020000_marketing_design_safeguards_rollback.sql restores the saved definitions.

create table public.rollback_marketing_safeguards (name text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.rollback_marketing_safeguards enable row level security;
revoke all on public.rollback_marketing_safeguards from public, anon, authenticated;
insert into public.rollback_marketing_safeguards (name, def)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
  and p.proname in ('email_claim','admin_comm_save','admin_comm_template_save','admin_comm_submit','admin_comm_review');

-- ---------- helpers ----------
create function public.comm_is_design(p_body text) returns boolean language sql immutable set search_path = '' as $$
  select starts_with(coalesce(p_body, ''), 'MAVS-MARKETING-DESIGN-V1' || chr(10)) $$;

create function public.comm_design_check(p_category text, p_channels text[], p_body text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if not public.comm_is_design(p_body) then return; end if;
  if length(p_body) > 19000 then raise exception 'The email design is invalid or too long.'; end if;
  if p_category is distinct from 'marketing' or not (coalesce(p_channels, '{}') <@ array['email'] and 'email' = any(p_channels)) then
    raise exception 'Designed newsletters must use the Marketing category and email channel only.'; end if;
end $$;

create function public.comm_postal_check(p_category text, p_channels text[]) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_category = 'marketing' and 'email' = any(coalesce(p_channels, '{}'))
     and coalesce(trim((select value from public.pilot_settings where key = 'mailing_address')), '') = '' then
    raise exception 'Marketing emails must include a postal address. Add the mailing address in Admin → Settings first.'; end if;
end $$;

-- ---------- P2: save checks (same as 20261208102911, plus comm_design_check) ----------
create or replace function public.admin_comm_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; m public.comm_messages; ch text[] := array(select jsonb_array_elements_text(coalesce(p -> 'channels', '["in_app"]')));
begin
  perform public.admin_require('communications');
  perform public.comm_check(p);
  if not ch <@ array['in_app','email'] then raise exception 'Unknown channel'; end if;
  perform public.comm_design_check(p ->> 'category', ch, p ->> 'body');
  if (p ->> 'scheduled_at') is not null and (p ->> 'scheduled_at') <> '' and (p ->> 'scheduled_at')::timestamptz < now() - interval '5 minutes' then
    raise exception 'The send time is in the past'; end if;
  if v is null then
    insert into public.comm_messages (name, subject, created_by) values ('x', 'x', auth.uid()) returning id into v;
  else
    select * into m from public.comm_messages where id = v for update;
    if not found then raise exception 'Message not found'; end if;
    if m.status <> 'draft' then raise exception 'Only drafts can be edited. Cancel it or make a copy.'; end if;
  end if;
  update public.comm_messages set
    name = coalesce(nullif(trim(p ->> 'name'), ''), left(trim(p ->> 'subject'), 80)), category = p ->> 'category',
    subject = left(trim(p ->> 'subject'), 160), body = left(coalesce(p ->> 'body', ''), 20000),
    link_url = nullif(trim(coalesce(p ->> 'link_url', '')), ''), link_label = nullif(left(trim(coalesce(p ->> 'link_label', '')), 40), ''),
    channels = ch, audience = coalesce(p -> 'audience', '{}'), template_id = nullif(p ->> 'template_id', '')::uuid,
    scheduled_at = nullif(p ->> 'scheduled_at', '')::timestamptz, test_sent_at = null, updated_by = auth.uid(), updated_at = now()
  where id = v;
  return v;
end $$;

create or replace function public.admin_comm_template_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform public.admin_require('communications');
  perform public.comm_check(p);
  if length(trim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Name the template'; end if;
  perform public.comm_design_check(p ->> 'category', array(select jsonb_array_elements_text(coalesce(p -> 'channels', '["in_app"]'))), p ->> 'body');
  if v is null then insert into public.comm_templates (name, subject, created_by) values ('x', 'x', auth.uid()) returning id into v; end if;
  update public.comm_templates set name = left(trim(p ->> 'name'), 80), category = p ->> 'category', subject = left(trim(p ->> 'subject'), 160),
    body = left(coalesce(p ->> 'body', ''), 20000), link_url = nullif(trim(coalesce(p ->> 'link_url', '')), ''),
    link_label = nullif(left(trim(coalesce(p ->> 'link_label', '')), 40), ''),
    channels = array(select jsonb_array_elements_text(coalesce(p -> 'channels', '["in_app"]'))),
    archived = coalesce((p ->> 'archived')::boolean, false), updated_at = now(), updated_by = auth.uid()
  where id = v;
  if not found then raise exception 'Template not found'; end if;
  return v;
end $$;

-- ---------- P2 + P3: submit and approval (same as 20261208102911, plus the two checks) ----------
create or replace function public.admin_comm_submit(p_id uuid, p_confirm int) returns text language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages; total int; th int := coalesce((select value::int from public.pilot_settings where key = 'comm_approval_threshold'), 25);
begin
  perform public.admin_require_fresh('communications');
  select * into m from public.comm_messages where id = p_id for update;
  if not found then raise exception 'Message not found'; end if;
  if m.status <> 'draft' then raise exception 'Already submitted'; end if;
  perform public.comm_design_check(m.category, m.channels, m.body);
  perform public.comm_postal_check(m.category, m.channels);
  if m.test_sent_at is null then raise exception 'Send yourself a test first (required after every edit)'; end if;
  select count(*) into total from public.comm_audience(m.audience);
  if total = 0 then raise exception 'Nobody matches this audience'; end if;
  if p_confirm is distinct from total then raise exception 'Type the number of recipients (%) to confirm', total; end if;
  if m.scheduled_at is not null and m.scheduled_at < now() - interval '5 minutes' then raise exception 'The send time is in the past. Edit the draft.'; end if;
  perform set_config('mavs.reason', 'Message: ' || m.subject, true);
  if total > th or public.comm_is_everyone(m.audience) then
    update public.comm_messages set status = 'pending_approval', confirmed_count = total, submitted_by = auth.uid(), submitted_at = now() where id = p_id;
    perform public.security_alert('comm_review', auth.uid(), (select email from auth.users where id = auth.uid()),
      'Message waiting for a second admin: "' || m.subject || '" to ' || total || ' members');
    return 'pending_approval';
  end if;
  update public.comm_messages set status = 'scheduled', confirmed_count = total, submitted_by = auth.uid(), submitted_at = now() where id = p_id;
  if coalesce(m.scheduled_at, now()) <= now() then perform public.comm_send(p_id); return 'sent'; end if;
  return 'scheduled';
end $$;

create or replace function public.admin_comm_review(p_id uuid, p_approve boolean, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare m public.comm_messages;
begin
  perform public.admin_require_fresh('communications');
  select * into m from public.comm_messages where id = p_id for update;
  if not found or m.status <> 'pending_approval' then raise exception 'Nothing waiting for approval'; end if;
  if auth.uid() in (m.submitted_by, m.created_by, m.updated_by) then raise exception 'A different administrator has to approve this send'; end if;
  perform set_config('mavs.reason', coalesce(p_note, ''), true);
  if not coalesce(p_approve, false) then
    update public.comm_messages set status = 'draft', review_note = p_note, approved_by = null, test_sent_at = null where id = p_id;
    return 'returned';
  end if;
  perform public.comm_design_check(m.category, m.channels, m.body);
  perform public.comm_postal_check(m.category, m.channels);
  update public.comm_messages set status = 'scheduled', approved_by = auth.uid(), approved_at = now(), review_note = p_note where id = p_id;
  if coalesce(m.scheduled_at, now()) <= now() then perform public.comm_send(p_id); return 'sent'; end if;
  return 'scheduled';
end $$;

-- ---------- P1: capability-aware claim (same as 20261208161342, plus p_caps and the filter) ----------
drop function public.email_claim(integer);
create function public.email_claim(p_limit int default 20, p_caps text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.email_outbox; t public.email_types; m public.comm_messages; out jsonb := '[]'; s jsonb; first text; tok text; subj text; body text; btn text; lnk text;
begin
  if coalesce((select value from public.pilot_settings where key = 'email_provider'), 'none') = 'none' then return out; end if;
  update public.email_outbox set status = 'skipped', skip_reason = 'Expired before it could be sent', updated_at = now() where status = 'queued' and expires_at < now();
  -- A worker that died mid-send: try again with the same idempotency key (the provider drops the repeat if the first one went out).
  update public.email_outbox set status = 'queued', locked_at = null, updated_at = now() where status = 'sending' and locked_at < now() - interval '10 minutes';
  select jsonb_object_agg(key, value) into s from public.pilot_settings where key in ('platform_name','mailing_address','support_email','website_url');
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
  return out;
end $$;
-- ---------- grants (helpers are internal; the worker's claim stays service-role only) ----------
revoke execute on function public.comm_is_design(text), public.comm_design_check(text,text[],text), public.comm_postal_check(text,text[]),
  public.email_claim(integer,text[]) from public, anon, authenticated;
grant execute on function public.email_claim(integer,text[]) to service_role;
