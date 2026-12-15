import { createClient } from "@/lib/supabase/server";
import { offlineEnabled } from "@/lib/offline-gate";
import { offlineStatus } from "@/lib/offline-server";

// POST /api/offline/status {events:[id,...]}: on reconnect, which stored copies the device must wipe.
// Signed out -> wipe all (401). Disabled unless offline_showday is on AND the CSP is enforced.
export async function POST(req: Request) {
  if (!offlineEnabled()) return new Response(null, { status: 404 });
  if (Number(req.headers.get("content-length") ?? "0") > 4096) return new Response(null, { status: 413 });
  let ids: string[] = [];
  try { const b = await req.json() as { events?: unknown }; ids = Array.isArray(b.events) ? b.events.map(String).slice(0, 20) : []; } catch { /* empty */ }
  const r = await offlineStatus(await createClient(), ids);
  return new Response(JSON.stringify({ wipe: r.wipe, userId: r.userId ?? null, serverNow: Date.now() }), { status: r.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store, private" } });
}
