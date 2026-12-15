import { createClient } from "@/lib/supabase/server";
import { offlineEnabled, createUserLimiter } from "@/lib/offline-gate";
import { loadSnapshot } from "@/lib/offline-server";

// GET /api/offline/snapshot?event=<id>: the signed-in person's offline copy of a show for today and tomorrow.
// Disabled unless offline_showday is on AND the CSP is enforced. Identity from the session only. Never cached.
const limit = createUserLimiter(6);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: {
  "Content-Type": "application/json", "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" } });

export async function GET(req: Request) {
  if (!offlineEnabled()) return new Response(null, { status: 404 });
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return json({ error: "signed out" }, 401);
  if (!limit(user.id)) return json({ error: "too many requests" }, 429);
  const r = await loadSnapshot(sb, new URL(req.url).searchParams.get("event") ?? "");
  if (!r.ok) return json({ error: r.reason }, r.status);
  // Audit: who downloaded which show's copy, and whether phone numbers were included (count only).
  await sb.rpc("log_activity", { p_event: r.snapshot.eventId, p_action: "offline_snapshot", p_detail: `phones=${r.snapshot.phones.length}` });
  return json(r.snapshot);
}
