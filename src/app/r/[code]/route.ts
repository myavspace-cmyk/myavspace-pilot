import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SHARE_COOKIE, UUID } from "@/lib/share-marketing";

export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const response = NextResponse.redirect(new URL("/", request.url), 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "same-origin");
  const ua = request.headers.get("user-agent") ?? "";
  const prefetch = request.headers.get("purpose") === "prefetch" || request.headers.has("next-router-prefetch");
  if (!UUID.test(code) || prefetch || !ua || /bot|crawler|spider|preview|facebookexternalhit|slack|whatsapp|telegram|linkedin/i.test(ua)) return response;
  try {
    const sb = await createClient();
    const { data, error } = await sb.rpc("share_record_visit", { p_code: code });
    if (!error && typeof data === "string" && UUID.test(data)) {
      response.cookies.set(SHARE_COOKIE, data, { httpOnly: true, secure: new URL(request.url).protocol === "https:",
        sameSite: "lax", path: "/", maxAge: 30 * 24 * 60 * 60 });
    }
  } catch { /* A tracking failure should never block the landing page. */ }
  return response;
}
