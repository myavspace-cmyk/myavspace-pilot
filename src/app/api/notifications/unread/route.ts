import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// The signed-in person's unread notification count, for the menu badge (src/app/UnreadBadge.tsx).
// Same query and row-level security as the header bell: only this person's own rows are ever counted.
const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ count: null }, { status: 401, headers: noStore });
  const { count, error } = await sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null);
  if (error) return NextResponse.json({ count: null }, { status: 500, headers: noStore });
  return NextResponse.json({ count: count ?? 0 }, { headers: noStore });
}
