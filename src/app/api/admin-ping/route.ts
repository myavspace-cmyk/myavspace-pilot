import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Keeps an active admin's session alive (the database refreshes last_seen only while the session is still valid).
export async function POST() {
  const sb = await createClient();
  const { data } = await sb.rpc("admin_gate");
  return NextResponse.json({ state: typeof data === "string" ? data : "login" }, { headers: { "Cache-Control": "no-store" } });
}
