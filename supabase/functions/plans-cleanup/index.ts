// Floor plan cleanup (feature "floor_plans"; NOT deployed and NOT scheduled). Removes failed artifacts only:
// stale pending reservations (2 h), rejected uploads (24 h), verified-but-never-published uploads (7 days), discarded
// rows, and objects with no row. Superseded and current versions are NEVER removed automatically.
// Rows are claimed by plans_cleanup_claim (conditional UPDATE ... SKIP LOCKED, so a concurrent verify or publish that holds
// the row lock is skipped), then objects are deleted through the Storage API (never by deleting storage.objects rows).
// Invocation auth: the x-worker-secret header must equal the Vault/function secret PLANS_WORKER_SECRET. That secret
// does not exist yet; creating it needs founder approval before this job is scheduled.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SECRET = Deno.env.get("PLANS_WORKER_SECRET") ?? "";
const eq = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

Deno.serve(async (req) => {
  if (!SECRET || !eq(req.headers.get("x-worker-secret") ?? "", SECRET)) return new Response("Forbidden", { status: 403 });
  const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("plans_cleanup_claim", { p_limit: 500 });
  if (error) return new Response("Claim failed", { status: 500 });
  const paths = ((data ?? []) as { path: string }[]).map((r) => r.path);
  let removed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const { data: gone } = await admin.storage.from("room-plans").remove(paths.slice(i, i + 100));
    removed += gone?.length ?? 0;
  }
  return new Response(JSON.stringify({ claimed: paths.length, removed }), { headers: { "Content-Type": "application/json" } });
});
