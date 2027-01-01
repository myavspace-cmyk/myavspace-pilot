-- Email an invoice to an outside address (owner request 2026-12-31: "download invoice pdf or forward by email").
-- The sender types one address. The email holds no prices: it links to a private, read-only copy of the invoice
-- (/invoice-link/<token>) that works without an account, where the recipient can also download the PDF.
-- * Who can send: only the side that sent the invoice. Client invoices: the production company (not in-house
--   technicians). Labor invoices: the labor company office. Crew invoices: the crew member who sent it. Drafts never.
-- * Limits: 20 invoice emails per person a day, 5 per invoice a day, and not the same address twice in 10 minutes.
-- * Links last 30 days and the sender can turn one off at any time. Only a SHA-256 hash of each link is stored here.
-- * Replies go to the sender's own account email (reply-to), so questions reach them, not MyAVSpace.
-- Uses the existing email queue (email_outbox → send-email). email_fill gains {{amount}} and {{due}}; email_claim
-- passes a row's reply_to to the worker (the only change to it). Rollback: supabase/rollback/20261231050000_invoice_email_rollback.sql
begin;

create table public.invoice_shares (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('client','labor','crew')),
  invoice_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  to_email text not null check (length(to_email) between 3 and 254),
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  views int not null default 0,
  last_viewed_at timestamptz);
create index invoice_shares_invoice on public.invoice_shares (kind, invoice_id, created_at desc);
create index invoice_shares_sender on public.invoice_shares (sent_by, created_at desc);
alter table public.invoice_shares enable row level security;
revoke all on public.invoice_shares from public, anon, authenticated;

insert into public.email_types (key, label, category, recipients, kinds, managed_by, subject, body, button_label, sort, description) values
 ('invoice_share', 'Invoice emailed to someone', 'transaction', 'The address the sender types in (often outside MyAVSpace)', '{}', 'app',
  '{{org}} sent you invoice {{title}}',
  E'**{{org}}** sent you invoice **{{title}}** for **{{amount}}**{{due}}.\n\nOpen it to see the details and download a PDF. The link works for 30 days.\n\nQuestions about this invoice? Reply to this email to reach {{org}}.',
  'View invoice', 60, 'Sent when a company or crew member emails an invoice from MyAVSpace. Links to a private copy of that invoice.');

create or replace function public.email_fill(p_text text, p_vars jsonb, p_first text, p_settings jsonb) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(replace(replace(coalesce(p_text, ''),
    '{{title}}', coalesce(p_vars ->> 'title', '')), '{{first_name}}', coalesce(p_first, 'there')),
    '{{platform}}', coalesce(nullif(p_settings ->> 'platform_name', ''), 'MyAVSpace')),
    '{{inviter}}', coalesce(p_vars ->> 'inviter', 'A company')), '{{org}}', coalesce(p_vars ->> 'org', 'their company')),
    '{{amount}}', coalesce(p_vars ->> 'amount', '')), '{{due}}', coalesce(p_vars ->> 'due', '')) $$;

-- May the signed-in user send this invoice by email? Only the side that sent it, and never a draft.
create or replace function public.invoice_share_sender_ok(p_kind text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_event uuid; v_org uuid; v_user uuid; v_status text;
begin
  if (select auth.uid()) is null or p_id is null then return false; end if;
  if p_kind = 'client' then
    select i.event_id, e.production_org, i.status into v_event, v_org, v_status
      from public.invoices i join public.events e on e.id = i.event_id where i.id = p_id;
    return coalesce(v_status in ('sent','paid') and public.event_role(v_event) = 'production'
      and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'labor' then
    select labor_org, status into v_org, v_status from public.labor_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and public.is_member(v_org) and not public.is_inhouse_tech(v_org), false);
  elsif p_kind = 'crew' then
    select user_id, status into v_user, v_status from public.crew_invoices where id = p_id;
    return coalesce(v_status in ('sent','paid') and v_user = (select auth.uid()), false);
  end if;
  return false;
end $$;

-- What a link shows: the invoice itself, with no internal notes about payment. Null for drafts or missing invoices.
create or replace function public.invoice_share_doc(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb;
begin
  if p_kind = 'client' then
    select jsonb_build_object('kind', 'client', 'invoice_kind', i.kind, 'number', i.number, 'status', i.status, 'lines', i.lines,
        'subtotal', i.subtotal, 'tax_rate', i.tax_rate, 'total', i.total, 'due_date', i.due_date, 'notes', i.notes,
        'issued', coalesce(i.sent_at, i.created_at), 'paid_at', i.paid_at, 'show', e.name, 'show_start', e.start_date, 'show_end', e.end_date,
        'from', coalesce(po.name, 'Production company'), 'to', coalesce(pl.name, 'Client'))
      into d from public.invoices i join public.events e on e.id = i.event_id
      left join public.orgs po on po.id = e.production_org left join public.orgs pl on pl.id = e.planner_org
      where i.id = p_id and i.status <> 'draft';
  elsif p_kind = 'labor' then
    select jsonb_build_object('kind', 'labor', 'number', li.number, 'status', li.status, 'lines', li.lines, 'subtotal', li.total, 'tax_rate', 0,
        'total', li.total, 'due_date', li.due_date, 'notes', li.notes, 'issued', li.created_at, 'paid_at', li.paid_at, 'show', e.name,
        'from', coalesce(lo.name, 'Labor company'), 'to', coalesce(po.name, 'Production company'))
      into d from public.labor_invoices li left join public.events e on e.id = li.event_id
      left join public.orgs lo on lo.id = li.labor_org left join public.orgs po on po.id = li.production_org
      where li.id = p_id;
  elsif p_kind = 'crew' then
    select jsonb_build_object('kind', 'crew', 'number', c.number, 'status', c.status, 'lines', c.lines, 'subtotal', c.total, 'tax_rate', 0,
        'total', c.total, 'due_date', null, 'notes', c.notes, 'issued', c.created_at, 'paid_at', c.paid_at,
        'from', coalesce(nullif(p.full_name, ''), 'Crew member'), 'to', coalesce(lo.name, 'Labor company'))
      into d from public.crew_invoices c left join public.profiles p on p.id = c.user_id left join public.orgs lo on lo.id = c.labor_org
      where c.id = p_id;
  end if;
  return d;
end $$;

create or replace function public.invoice_share_send(p_kind text, p_id uuid, p_to text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); em text := lower(trim(coalesce(p_to, ''))); c public.account_controls; my_email text;
  tok text; sid uuid; d jsonb;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into c from public.account_controls where user_id = me;
  if coalesce(c.blocked, false) or c.suspended_until > now() or c.approval = 'rejected' then raise exception 'Your account can''t send email right now'; end if;
  if not public.invoice_share_sender_ok(p_kind, p_id) then raise exception 'Invoice not found'; end if;
  if length(em) > 254 or em !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    raise exception 'Enter one valid email address';
  end if;
  perform pg_advisory_xact_lock(hashtext('invoice_share:' || me::text));
  if (select count(*) from public.invoice_shares where sent_by = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Daily limit reached: you can email up to 20 invoices a day';
  end if;
  if (select count(*) from public.invoice_shares where kind = p_kind and invoice_id = p_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'This invoice was already emailed 5 times today. Try again tomorrow';
  end if;
  if exists (select 1 from public.invoice_shares where kind = p_kind and invoice_id = p_id and to_email = em and created_at > now() - interval '10 minutes') then
    raise exception 'Already sent to that address. Ask them to check their inbox and spam folder before sending again';
  end if;
  d := public.invoice_share_doc(p_kind, p_id);
  if d is null then raise exception 'Invoice not found'; end if;
  select email into my_email from auth.users where id = me;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.invoice_shares (kind, invoice_id, token_hash, to_email, sent_by)
    values (p_kind, p_id, encode(extensions.digest(tok, 'sha256'), 'hex'), em, me) returning id into sid;
  perform public.email_enqueue('invoice_share', null, 'invoice_share:' || sid::text, jsonb_build_object(
    'title', d ->> 'number', 'org', d ->> 'from', 'amount', to_char((d ->> 'total')::numeric, 'FM$999,999,990.00'),
    'due', case when d ->> 'due_date' is not null then ', due ' || to_char((d ->> 'due_date')::date, 'FMMon FMDD, YYYY') else '' end,
    'link', '/invoice-link/' || tok, 'reply_to', nullif(lower(trim(coalesce(my_email, ''))), '')), null, null, null, em);
  return jsonb_build_object('id', sid, 'to', em, 'expires_at', now() + interval '30 days');
end $$;

-- The private link. Works without an account; null once turned off, expired, or the invoice is gone or back to draft.
create or replace function public.invoice_share_view(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare sh public.invoice_shares; d jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into sh from public.invoice_shares where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found or sh.revoked_at is not null or sh.expires_at <= now() then return null; end if;
  d := public.invoice_share_doc(sh.kind, sh.invoice_id);
  if d is null then return null; end if;
  update public.invoice_shares set views = views + 1, last_viewed_at = now() where id = sh.id;
  return d || jsonb_build_object('expires_at', sh.expires_at);
end $$;

-- The sender's list for one invoice: who it went to, whether the email went out, and whether the link was opened.
create or replace function public.invoice_shares_list(p_kind text, p_id uuid)
  returns table(id uuid, to_email text, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz, views int, email_status text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.invoice_share_sender_ok(p_kind, p_id) then return; end if;
  return query select s.id, s.to_email, s.created_at, s.expires_at, s.revoked_at, s.views, coalesce(o.status, 'queued')
    from public.invoice_shares s left join public.email_outbox o on o.idem_key = 'invoice_share:' || s.id::text
    where s.kind = p_kind and s.invoice_id = p_id order by s.created_at desc limit 20;
end $$;

create or replace function public.invoice_share_revoke(p_share uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare sh public.invoice_shares;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  select * into sh from public.invoice_shares where id = p_share;
  if not found or not public.invoice_share_sender_ok(sh.kind, sh.invoice_id) then raise exception 'Link not found'; end if;
  update public.invoice_shares set revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, (select auth.uid())) where id = p_share;
  -- An email still waiting to go out is not sent.
  update public.email_outbox set status = 'skipped', skip_reason = 'Sender turned off the link', updated_at = now()
    where idem_key = 'invoice_share:' || p_share::text and status = 'queued';
end $$;

revoke execute on function public.invoice_share_sender_ok(text, uuid), public.invoice_share_doc(text, uuid) from public, anon, authenticated;
revoke execute on function public.invoice_share_send(text, uuid, text), public.invoice_shares_list(text, uuid), public.invoice_share_revoke(uuid),
  public.invoice_share_view(text) from public, anon, authenticated;
grant execute on function public.invoice_share_send(text, uuid, text), public.invoice_shares_list(text, uuid), public.invoice_share_revoke(uuid) to authenticated;
grant execute on function public.invoice_share_view(text) to anon, authenticated;

-- Pass a row's reply_to to the email worker (only change: one more field in each claimed job).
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
      'subject', subj, 'body', body, 'button', btn, 'link', lnk, 'unsub_token', tok, 'reply_to', r.vars ->> 'reply_to',
      'unsub_cat', case t.category when 'reminder' then 'reminders' when 'announcement' then 'announcements' end, 'settings', coalesce(s, '{}')));
  end loop;
  if held > 0 then
    perform public.security_alert('marketing_email_held', null, null, held || ' Marketing email(s) held because the mailing address is missing. '
      || 'Add it in Admin → Settings, then resume them in Admin → Email.');
  end if;
  return out;
end $$;

commit;
