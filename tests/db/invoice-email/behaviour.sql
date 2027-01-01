create or replace function pg_temp.ok(n text, c boolean) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'PASS: ' else 'FAIL: ' end || n; end $$;
create or replace function pg_temp.err(n text, q text, want text) returns void language plpgsql as $$
declare m text;
begin
  begin execute q; m := null; exception when others then m := sqlerrm; end;
  perform pg_temp.ok(n || coalesce(' [' || m || ']', ''), case when want is null then m is null else position(want in coalesce(m, '')) > 0 end);
end $$;
create temp table tok (who text, t text);
grant all on tok to public;
-- Who may send
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.err('E1 production office emails a sent client invoice', $q$select public.invoice_share_send('client', '30000000-0000-0000-0000-000000000001', '  Client@Outside.example ')$q$, null);
select pg_temp.ok('E1b one email queued to the typed address, from the queue, with reply-to the sender',
  (select count(*) = 1 and bool_and(o.to_email = 'client@outside.example' and o.type_key = 'invoice_share' and o.user_id is null and o.status = 'queued'
     and o.vars ->> 'reply_to' = 'prod@example.com' and o.vars ->> 'org' = 'Acme Production' and o.vars ->> 'title' = 'INV-1042'
     and o.vars ->> 'amount' = '$1,391.00' and o.vars ->> 'due' = ', due Jan 15, 2027' and o.vars ->> 'link' ~ '^/invoice-link/[0-9a-f]{48}$') from public.email_outbox o));
insert into tok select 'client', substr(vars ->> 'link', 15) from public.email_outbox;
select pg_temp.ok('E1c only a hash of the link is stored with the share',
  (select s.token_hash = encode(extensions.digest(t.t, 'sha256'), 'hex') and s.token_hash <> t.t from public.invoice_shares s, tok t where t.who = 'client'));
select pg_temp.ok('E1d subject and body read right, with no line items or prices beyond the total',
  public.email_fill(et.subject, o.vars, 'there', '{}') = 'Acme Production sent you invoice INV-1042'
  and public.email_fill(et.body, o.vars, 'there', '{}') like '**Acme Production** sent you invoice **INV-1042** for **$1,391.00**, due Jan 15, 2027.%Reply to this email to reach Acme Production.'
  and et.button_label = 'View invoice' and et.category = 'transaction')
  from public.email_types et, public.email_outbox o where et.key = 'invoice_share';
select pg_temp.err('E2 drafts can''t be emailed', $q$select public.invoice_share_send('client', '30000000-0000-0000-0000-000000000002', 'a@b.example')$q$, 'Invoice not found');
select pg_temp.err('E2b labor invoices are not the production side''s to send', $q$select public.invoice_share_send('labor', '40000000-0000-0000-0000-000000000001', 'a@b.example')$q$, 'Invoice not found');
set test.uid = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.err('E3 in-house technicians can''t email client invoices', $q$select public.invoice_share_send('client', '30000000-0000-0000-0000-000000000001', 'a@b.example')$q$, 'Invoice not found');
set test.uid = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.err('E4 the client (billed side) can''t send it on', $q$select public.invoice_share_send('client', '30000000-0000-0000-0000-000000000001', 'a@b.example')$q$, 'Invoice not found');
set test.uid = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.err('E5 outsiders can''t', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'a@b.example')$q$, 'Invoice not found');
set test.uid = '';
select pg_temp.err('E6 not signed in: refused', $q$select public.invoice_share_send('client', '30000000-0000-0000-0000-000000000001', 'a@b.example')$q$, 'Sign in first');
set test.uid = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.err('E7 labor office emails its labor invoice', $q$select public.invoice_share_send('labor', '40000000-0000-0000-0000-000000000001', 'ap@acme.example')$q$, null);
set test.uid = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.err('E8 crew member emails their own crew invoice', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'me@home.example')$q$, null);
select pg_temp.ok('E8b named after the person who sent it', (select vars ->> 'org' = 'Sam Tech' and vars ->> 'due' = '' from public.email_outbox where vars ->> 'title' = 'CI-3'));
-- Addresses and limits
select pg_temp.err('E9a two addresses refused', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'a@b.example, c@d.example')$q$, 'Enter one valid email address');
select pg_temp.err('E9b header injection refused', format('select public.invoice_share_send(%L, %L, %L)', 'crew', '50000000-0000-0000-0000-000000000001', E'a@b.example\nBcc: c@d.example'), 'Enter one valid email address');
select pg_temp.err('E9c no domain refused', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'a@localhost')$q$, 'Enter one valid email address');
select pg_temp.err('E9d too long refused', format('select public.invoice_share_send(%L, %L, %L)', 'crew', '50000000-0000-0000-0000-000000000001', repeat('a', 250) || '@b.example'), 'Enter one valid email address');
select pg_temp.err('E10 same address twice in 10 minutes refused', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'ME@home.example')$q$, 'Already sent to that address');
select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'n' || g || '@x.example') from generate_series(1, 4) g;
select pg_temp.err('E11 at most 5 emails per invoice a day', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'n9@x.example')$q$, 'already emailed 5 times today');
update public.invoice_shares set invoice_id = gen_random_uuid() where sent_by = auth.uid();  -- spread them out, to reach the personal limit
insert into public.invoice_shares (kind, invoice_id, token_hash, to_email, sent_by)
  select 'crew', gen_random_uuid(), encode(extensions.digest(g::text, 'sha256'), 'hex'), 'z@x.example', auth.uid() from generate_series(1, 15) g;
select pg_temp.err('E12 at most 20 invoice emails per person a day', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'new@x.example')$q$, 'Daily limit reached');
delete from public.invoice_shares where sent_by = auth.uid();
insert into public.account_controls values (auth.uid(), true, null, null);
select pg_temp.err('E13 blocked accounts can''t send', $q$select public.invoice_share_send('crew', '50000000-0000-0000-0000-000000000001', 'new@x.example')$q$, 'can''t send email right now');
delete from public.account_controls;
-- The link
set test.uid = '';
select pg_temp.ok('V1 the link opens without an account and shows the invoice, not the payment note',
  (with v as materialized (select public.invoice_share_view(t) d from tok where who = 'client')
   select d ->> 'number' = 'INV-1042' and d ->> 'from' = 'Acme Production' and d ->> 'to' = 'Bright Events' and (d ->> 'total')::numeric = 1391
     and not (d ? 'paid_note') and not (d ? 'event_id') from v));
select pg_temp.ok('V1b opening it is counted', (select views = 1 and last_viewed_at is not null from public.invoice_shares where kind = 'client'));
select pg_temp.ok('V2 a wrong or malformed link shows nothing', public.invoice_share_view(repeat('0', 48)) is null and public.invoice_share_view('x'' or 1=1') is null and public.invoice_share_view(null) is null);
update public.invoices set status = 'void' where number = 'INV-1042';
select pg_temp.ok('V3 a voided invoice shows as void', (select public.invoice_share_view(t) ->> 'status' = 'void' from tok where who = 'client'));
update public.invoices set status = 'draft' where number = 'INV-1042';
select pg_temp.ok('V4 back to draft: the link shows nothing', (select public.invoice_share_view(t) is null from tok where who = 'client'));
update public.invoices set status = 'sent' where number = 'INV-1042';
update public.invoice_shares set expires_at = now() - interval '1 second' where kind = 'client';
select pg_temp.ok('V5 expired links show nothing', (select public.invoice_share_view(t) is null from tok where who = 'client'));
update public.invoice_shares set expires_at = now() + interval '30 days' where kind = 'client';
-- The sender's list and turning a link off
set test.uid = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.ok('L1 outsiders see no list', (select count(*) from public.invoice_shares_list('client', '30000000-0000-0000-0000-000000000001')) = 0);
select pg_temp.err('L2 outsiders can''t turn a link off', format('select public.invoice_share_revoke(%L)', (select id from public.invoice_shares where kind = 'client')), 'Link not found');
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.ok('L3 the sender sees who it went to and the email status',
  (select count(*) = 1 and bool_and(to_email = 'client@outside.example' and email_status = 'queued' and views = 2) from public.invoice_shares_list('client', '30000000-0000-0000-0000-000000000001')));
select public.invoice_share_revoke((select id from public.invoice_shares where kind = 'client'));
set test.uid = '';
select pg_temp.ok('L4 turned off: the link shows nothing, and the waiting email won''t go out',
  (select public.invoice_share_view(t) is null from tok where who = 'client')
  and (select status = 'skipped' from public.email_outbox where vars ->> 'title' = 'INV-1042'));
-- Permissions
select pg_temp.ok('P1 no direct table access; only the link viewer is open to the public',
  not has_table_privilege('authenticated', 'public.invoice_shares', 'select') and not has_table_privilege('anon', 'public.invoice_shares', 'select')
  and has_function_privilege('anon', 'public.invoice_share_view(text)', 'execute')
  and not has_function_privilege('anon', 'public.invoice_share_send(text,uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.invoice_shares_list(text,uuid)', 'execute')
  and not has_function_privilege('anon', 'public.invoice_share_revoke(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.invoice_share_doc(text,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.invoice_share_sender_ok(text,uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.invoice_share_send(text,uuid,text)', 'execute'));
select pg_temp.ok('P2 row security on; every new function is security definer with an empty search_path',
  (select relrowsecurity from pg_class where oid = 'public.invoice_shares'::regclass)
  and (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 6 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'invoice_share%'));
select pg_temp.ok('P3 other email types fill exactly as before', public.email_fill('Hi {{first_name}}, {{title}} from {{org}} on {{platform}}', '{"title":"T","org":"O"}', 'Ann', '{}') = 'Hi Ann, T from O on MyAVSpace');
