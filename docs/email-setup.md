# Email setup (Phase 11)

Email is built and deployed but **off** until these steps are done. Nothing is sent while MAVS Admin > Email shows "Off".

## How it works
- In-app notifications already go only to people allowed to see the show or request. Each new notification of an emailable kind is copied to `email_outbox` for the same person (`trg_notification_email`). Communications emails (`comm_deliveries` rows recorded "held") join the same queue.
- `pg_cron` job `mavs-email-worker` runs `email_kick()` every minute. If email is on and something is waiting, it calls the `send-email` Edge Function with a shared secret from Vault.
- The function claims rows (`email_claim`, service role only), renders the branded layout, sends through Resend with `Idempotency-Key` = the row's unique key, and records the result (`email_mark`). Errors retry with backoff (up to 5 tries); bad addresses fail at once. Failures never block the booking or staffing action that caused them.
- Job `mavs-reminders` (hourly, 8 AM-9 PM platform time) creates call-tomorrow, check-in, invoice-needed and recap reminders once each.
- Sign-in emails (confirm, magic link, reset, invite, email change) are sent by Supabase Auth through custom SMTP, so they work even when app email is off.

## 1. Resend account and domain
1. Create a Resend account (myavspace@gmail.com) and add a sending domain, preferably a subdomain such as `mail.myavspace.com`.
2. Add the DNS records Resend shows at your DNS host: SPF (TXT), DKIM (TXT/CNAME), and the MX/return-path record. Add DMARC too: TXT at `_dmarc.myavspace.com` = `v=DMARC1; p=none; rua=mailto:dmarc@myavspace.com` (tighten to `quarantine` after a few clean weeks).
3. Wait for the domain to show **Verified**.
4. Create an API key with "Sending access" for that domain only.

## 2. Supabase Auth custom SMTP (sign-in emails)
Supabase > Authentication > Emails > SMTP Settings > Enable custom SMTP:
- Host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key (or a second key just for SMTP).
- Sender email `no-reply@mail.myavspace.com`, sender name `MyAVSpace`.
- Then raise Authentication > Rate Limits > emails per hour (the built-in limit is tiny).

Templates: Authentication > Emails > Templates. Paste each file from `supabase/templates/` (confirmation, magic_link, recovery, invite, email_change, reauthentication). Subjects: "Confirm your MyAVSpace email", "Your MyAVSpace sign-in link", "Reset your MyAVSpace password", "You're invited to MyAVSpace", "Confirm your new MyAVSpace email", "Your MyAVSpace verification code". They use `{{ .ConfirmationURL }}`, so the existing /auth/callback flow keeps working.

## 3. Edge Function secrets
Make one long random value for the worker secret (for example `openssl rand -hex 32`). Then in Supabase > Edge Functions > Secrets (or `supabase secrets set`):
- `RESEND_API_KEY` = the Resend key
- `EMAIL_FROM` = `MyAVSpace <notifications@mail.myavspace.com>`
- `EMAIL_WORKER_SECRET` = the random value
- `APP_URL` = `https://myavspace-pilot.vercel.app` (or the real domain later)
- optional `EMAIL_REPLY_TO` = the support inbox

## 4. Vault entries for the cron job
Supabase > SQL editor:
```sql
select vault.create_secret('https://vfegzpurhlsdansctrpl.supabase.co/functions/v1/send-email', 'email_worker_url');
select vault.create_secret('<the same random value>', 'email_worker_secret');
```
MAVS Admin > Email then shows "Worker connected".

## 4b. Delivery reports (Resend webhook)
So the delivery log shows Delivered / Bounced / Marked as spam, and bad addresses go on the do-not-email list:
1. Resend > Webhooks > Add endpoint: `https://vfegzpurhlsdansctrpl.supabase.co/functions/v1/email-events`.
2. Events: `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`.
3. Copy the endpoint's signing secret (starts with `whsec_`) into Supabase Edge Function secrets as `RESEND_WEBHOOK_SECRET`.
4. Send yourself a sample from MAVS Admin > Email. Within a minute the delivery log should show "Delivered", and the Email page "Last report".
Without the secret the function answers 503 and nothing changes; events with a bad signature are refused.

## 5. Platform Settings
Fill in the mailing address and support email at MAVS Admin > Platform Settings. The mailing address appears in every email footer (required for marketing email under CAN-SPAM).

## 6. Test, then turn it on
1. MAVS Admin > Email > open a type > "Send me a sample" (queues one to your own address).
2. Turn email on (needs the Settings permission and a fresh sign-in). The sample goes out within a minute. Check MAVS Admin > Email > Delivery log.
3. In Communications, send a test message with the Email channel to yourself.
4. Check Gmail "Show original": SPF, DKIM and DMARC should all say PASS.

Waiting emails older than their limit (3 days for work emails, 20 hours for reminders, 7 days for service and 14 days for announcements) are dropped instead of being sent late when email is first turned on.

## What else runs (Jan 2027 improvements)
- Instant sending: queuing a due email pokes the worker right away (at most once every 3 seconds). The every-minute job is the backup.
- Daily summary: members can choose one morning email (7 AM platform time, job `mavs-email-digest`) for FYI updates: crew replies, hours, staffing hand-backs, applications, class sign-ups, new sign-ups. Offers, schedule changes, cancellations and invoices always go right away.
- Members can turn off each reminder type separately (Settings > Email & notifications).
- 3 or more failed or bounced emails within an hour raise a Security Center alert ("Emails failing").
- Do-not-email list: MAVS Admin > Email > Do-not-email list. Spam complaints also turn off that member's optional email; lifting one needs a note.

## Changing or removing
- Edit subjects and text at MAVS Admin > Email. Security, service and transaction emails can't be switched off; reminders and announcements can.
- To stop all sending at once: "Turn email off" on the same page. Emails then wait in the queue.
- Rollback SQL: `supabase/rollback/20261208161342_email_notifications_rollback.sql` (run by hand; it drops objects).
