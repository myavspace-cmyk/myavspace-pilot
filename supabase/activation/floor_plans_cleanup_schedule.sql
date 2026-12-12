-- NOT APPLIED. Activation step for the floor plan cleanup job, to run only after ALL of:
--   1. founder approval to activate floor plans;
--   2. approval of a new shared secret: Vault secrets plans_worker_url and plans_worker_secret, and the same value
--      as the PLANS_WORKER_SECRET Edge Function secret (no new secret exists yet);
--   3. the plans-cleanup Edge Function deployed.
-- Removes failed artifacts only (see plans_cleanup_claim). Never removes superseded or current versions.
create or replace function public.plans_kick() returns void language plpgsql security definer set search_path = '' as $$
declare u text; s text;
begin
  if not exists (select 1 from public.feature_flags where key = 'floor_plans' and status <> 'off' and not emergency_off) then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'plans_worker_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'plans_worker_secret';
  if u is null or s is null then return; end if;
  perform net.http_post(url := u, headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-secret', s), body := '{}'::jsonb, timeout_milliseconds := 55000);
end $$;
revoke execute on function public.plans_kick() from public, anon, authenticated;
select cron.schedule('plans-cleanup', '*/15 * * * *', 'select public.plans_kick()');
