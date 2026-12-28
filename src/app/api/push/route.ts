import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Phone pings. Used by the Settings page and by the service worker (public/sw.js), always with the person's own session.
//   GET  -> this person's waiting pings (each returned once), for the service worker to show when a push arrives.
//   POST -> { action: "subscribe" | "unsubscribe", endpoint, label? } to switch pings on or off for this device.
const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ items: [] }, { status: 401, headers: noStore });
  const { data, error } = await sb.rpc("push_take");
  if (error) return NextResponse.json({ items: [] }, { status: 500, headers: noStore });
  return NextResponse.json({ items: Array.isArray(data) ? data : [] }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  // Same-origin only: a page on another site can't switch pings on or off for a signed-in person.
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return NextResponse.json({ error: "Bad origin" }, { status: 403, headers: noStore });
  const body = (await req.json().catch(() => null)) as { action?: string; endpoint?: string; label?: string } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (!endpoint || endpoint.length > 1000) return NextResponse.json({ error: "Missing device" }, { status: 400, headers: noStore });
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore });
  const { error } = body?.action === "unsubscribe"
    ? await sb.rpc("push_unsubscribe", { p_endpoint: endpoint })
    : body?.action === "subscribe"
      ? await sb.rpc("push_subscribe", { p_endpoint: endpoint, p_label: typeof body.label === "string" ? body.label.slice(0, 80) : null })
      : { error: { message: "Unknown action" } };
  if (error) return NextResponse.json({ error: error.message }, { status: 400, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
