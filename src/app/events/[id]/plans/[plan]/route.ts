import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUuid, SIGNED_URL_SECONDS } from "@/lib/floor-plans";

// Opens one floor plan. Each view checks access (flag + row-level security on the plan row and the stored object), then
// creates a fresh signed URL that expires in 120 seconds. Nothing is cached or reused.
const nope = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; plan: string }> }) {
  const { id, plan } = await params;
  if (!isUuid(id) || !isUuid(plan)) return nope();
  const sb = await createClient();
  const on = await sb.rpc("feature_on", { p_key: "floor_plans" });
  if (on.error || on.data !== true) return nope();
  const { data, error } = await sb.from("room_plans").select("storage_path, event_id, status").eq("id", plan).eq("event_id", id).maybeSingle();
  const row = data as { storage_path: string; status: string } | null;
  if (error || !row || !["published", "superseded"].includes(row.status)) return nope();
  const signed = await sb.storage.from("room-plans").createSignedUrl(row.storage_path, SIGNED_URL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) return nope();
  const res = NextResponse.redirect(signed.data.signedUrl, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
