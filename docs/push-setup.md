# Phone alerts (Web Push) setup

Phone alerts are built but **off** until these steps are done. Nothing is sent while `pilot_settings.push_provider` is `none`. Every step below changes production or creates a credential, so each needs the owner's approval.

## How it works
- A member opens **Settings → Phone alerts** and taps **Turn on phone alerts**. The browser asks for permission and creates a push address for that device. The app saves it (`push_subscribe`).
  - **iPhone/iPad:** works only after MyAVSpace is added to the Home Screen and opened from there (iOS 16.4 or later).
  - **Android:** works in Chrome, or from the installed app.
- Every new in-app notification also queues a phone ping (`trg_notification_push` → `push_outbox`), but only:
  - for people with alerts on, and
  - at the level they chose. **Urgent only** (the default) covers call-time and schedule changes, cancellations, new booking offers, check-in reminders and crew dropping out. **Urgent + work updates** and **Everything** add more.
- **Quiet hours** (default 22:00–07:00, America/New_York) hold pings until they end. Urgent pings still come through unless the member turns that off.
- `pg_cron` job `mavs-push-worker` runs `push_kick()` every minute. If alerts are on and something is due, it calls the `send-push` Edge Function with a shared secret from Vault.
- The function sends **one content-free push** per device. The phone wakes and pings with its normal notification sound. The service worker then fetches that person's waiting pings over their own signed-in session (`GET /api/push` → `push_take`) and shows them.
  - Push services (Google, Apple, Mozilla, Microsoft) never see any text.
  - If the person is signed out, the phone shows a plain "You have a new notification."
- Dead devices (404/410 from the push service) are removed automatically. Failures retry with backoff, up to 5 tries. Records are pruned after 30 days.

## 1. VAPID keys (one pair for the app)
Run this on your own computer, not in chat. Keep the private key secret.
```sh
node -e "const c=require('crypto');const{publicKey,privateKey}=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const p=publicKey.export({format:'jwk'}),s=privateKey.export({format:'jwk'});const b=x=>Buffer.from(x,'base64url');console.log('VAPID_PUBLIC_KEY='+Buffer.concat([Buffer.from([4]),b(p.x),b(p.y)]).toString('base64url'));console.log('VAPID_PRIVATE_KEY='+s.d)"
```

## 2. Edge Function and its secrets
Deploy `supabase/functions/send-push`. Then, in Supabase → Edge Functions → Secrets, add:
- `VAPID_PUBLIC_KEY` = the public key from step 1
- `VAPID_PRIVATE_KEY` = the private key from step 1
- `VAPID_SUBJECT` = `mailto:` followed by the support address, e.g. `mailto:support@myavspace.com`
- `PUSH_WORKER_SECRET` = a long random value (e.g. `openssl rand -hex 32`)

## 3. Vercel environment variable
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` = the **public** key from step 1 (Production). Redeploy so Settings can offer the button. The private key never goes to Vercel.

## 4. Database
Apply `supabase/migrations/20261229010000_push_notifications.sql`, after #147's migration. Then add the Vault entries in the SQL editor:
```sql
select vault.create_secret('https://vfegzpurhlsdansctrpl.supabase.co/functions/v1/send-push', 'push_worker_url');
select vault.create_secret('<the same PUSH_WORKER_SECRET value>', 'push_worker_secret');
```

## 5. Test, then switch on
1. Turn on phone alerts in Settings on your own phone, then tap **Send me a test ping**. The ping waits while the provider is off.
2. Switch on: `update public.pilot_settings set value = 'webpush' where key = 'push_provider';`. The test ping should arrive within a minute.
3. Check `select status, last_error, count(*) from public.push_outbox group by 1, 2;`.

## Turning it off
- Everyone: `update public.pilot_settings set value = 'none' where key = 'push_provider';`. Pings then wait in the queue.
- One member: **Turn off on this device** in Settings, or a phone-level notification block.
- Remove completely: unschedule `mavs-push-worker` and `mavs-push-prune`, drop trigger `notification_push` on `public.notifications`, then drop the `push_*` functions and the three `push_*` tables.

## Local check
`PGHOST=<socket dir> PGUSER=postgres bash tests/db/push-notifications/run.sh` runs 29 behaviour checks against a throwaway PostgreSQL with stand-ins for auth, Vault, pg_net and pg_cron. No Supabase or network.
