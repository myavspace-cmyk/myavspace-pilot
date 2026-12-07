import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Records the click on the viewer's own impression and sends them to the campaign's saved https address (never one from the URL).
export async function GET(req: NextRequest) {
  const i = req.nextUrl.searchParams.get("i") ?? "";
  const home = new URL("/", req.url);
  if (!/^[0-9a-f-]{36}$/i.test(i)) return NextResponse.redirect(home);
  const sb = await createClient();
  const { data } = await sb.rpc("ad_click", { p_impression: i });
  const url = typeof data === "string" ? data : "";
  return NextResponse.redirect(/^https:\/\//i.test(url) ? url : home);
}
