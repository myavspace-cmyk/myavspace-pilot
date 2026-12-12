# Floor plans: activation setup and cost (for founder review)

**Nothing here has been done.** No secret has been created, nothing is deployed, nothing is scheduled, and no migration is applied. Each step below needs the founder's explicit approval and is run by an authorized person, not by Claude.

## What activation needs
1. The migrations applied in order on the pilot:
   - `20261213100000_workspaces_flag.sql`
   - `20261213110000_room_run_of_show.sql`
   - `20261213120000_room_floor_plans.sql`

   Each is behind a separate approval.
2. Two Edge Functions deployed.
   - **`plans-verify`** checks each upload. It is called by the app server with the uploader's own sign-in token. **It needs no new secret.** It uses the built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase provides to every function.
   - **`plans-cleanup`** removes failed uploads only. It **needs one new secret** (below).
3. **One new shared secret**, used only by the cleanup job. Approval is pending; this is the "new secret" item.
   - It is stored twice:
     - as the Edge Function secret `PLANS_WORKER_SECRET`;
     - in Vault as `plans_worker_secret`, with the function URL in Vault as `plans_worker_url`.
   - It is never in the repository or the app.
4. The cleanup schedule: `supabase/activation/floor_plans_cleanup_schedule.sql`, which runs pg_cron every 15 minutes.
5. Turning the flags on: `ros` first, then `floor_plans`, each through the existing admin feature controls. Use `allow_users` for internal testing first.

## Exact steps (after approval)
1. **Generate the secret on a trusted machine:** `openssl rand -hex 32`. Do not paste it into chat, GitHub or email.
2. **Set the function secret:** `supabase secrets set PLANS_WORKER_SECRET=<value> --project-ref vfegzpurhlsdansctrpl`.
3. **Add the Vault entries** (SQL editor, as the project owner):
   - `select vault.create_secret('https://vfegzpurhlsdansctrpl.supabase.co/functions/v1/plans-cleanup', 'plans_worker_url');`
   - `select vault.create_secret('<value>', 'plans_worker_secret');`
4. **Deploy the functions:**
   - `supabase functions deploy plans-verify --project-ref vfegzpurhlsdansctrpl`. Keep JWT verification on; the function also verifies the caller itself.
   - `supabase functions deploy plans-cleanup --no-verify-jwt --project-ref vfegzpurhlsdansctrpl`. It is protected by the worker secret instead; pg_cron has no user token.
5. **Apply the migrations,** each with its own approval.
6. **Run the activation script** `supabase/activation/floor_plans_cleanup_schedule.sql`.
7. **Smoke test with the flags on for internal accounts only** (`allow_users`):
   - reserve, upload, verify and publish;
   - open a plan;
   - confirm a crew member in another room can't see it.

## Rollback
- **Default:**
  - `supabase/rollback/20261213120000_room_floor_plans_disable.sql` turns the flag off and revokes the RPCs. Files are kept.
  - Unschedule the job: `select cron.unschedule('plans-cleanup');`.
- **Full removal:** see the destructive rollback script. Export plans first, and empty the bucket through the Storage API, never by deleting `storage.objects` rows.

## Cost (Supabase Pro, current published allowances)
| Item | Pro plan includes | Over the allowance | Expected pilot use |
|---|---|---|---|
| Edge Function invocations | 2 million a month | $2 per million | About 3,000 a month (cleanup every 15 minutes, plus one per upload) |
| File storage | 100 GB | $0.021 per GB | At most about 1.5 GB a year at pilot scale |
| Egress | 250 GB | $0.09 per GB | Under 5 GB a month |

**Expected additional cost: $0.** All three items stay well inside the Pro allowances.
- The Pro plan's spend cap is **on by default**, which blocks overage charges.
- The founder should confirm the cap is still on in the Supabase billing settings, because its current state hasn't been verified.
- Superseded plan versions are never deleted automatically, so storage grows slowly with use. It still stays far below 100 GB at pilot scale.

Sources: Supabase pricing (supabase.com/pricing), Edge Functions pricing (supabase.com/docs/guides/functions/pricing), and the egress cost FAQ (supabase.com/kb/faqs/platform/egress-cost), as of December 2026.

## Residual risk (accepted in review, documented)
- Signed links to plan files last 120 seconds. They are created fresh for each view after an access check, and are never cached or embedded.
- A link already opened keeps working for up to 120 seconds after access is removed or the flag is turned off.
