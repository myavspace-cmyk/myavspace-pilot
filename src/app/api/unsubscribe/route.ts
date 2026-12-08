import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// RFC 8058 one-click unsubscribe (List-Unsubscribe-Post) for optional emails: reminders or announcements.
// Mail apps POST here; a GET (a person clicking) goes to the confirmation page instead, so link scanners can't unsubscribe anyone.
const cat = (c: string | null) => (c === "reminders" ? "reminders" : "announcements");

export async function POST(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t") ?? "";
  const sb = await createClient();
  const { data } = await sb.rpc("comm_unsubscribe_category", { p_token: t, p_cat: cat(req.nextUrl.searchParams.get("c")) });
  return new NextResponse(data === "ok" ? "Unsubscribed" : "Invalid link", { status: data === "ok" ? 200 : 400 });
}

export async function GET(req: NextRequest) {
  const url = new URL("/unsubscribe", req.url);
  url.searchParams.set("t", req.nextUrl.searchParams.get("t") ?? "");
  url.searchParams.set("c", cat(req.nextUrl.searchParams.get("c")));
  return NextResponse.redirect(url);
}
