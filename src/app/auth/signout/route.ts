import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  // Auto logout ends only the session that was inactive; choosing Sign out works as before.
  const inactive = request.nextUrl.searchParams.get("reason") === "inactive";
  await (inactive ? supabase.auth.signOut({ scope: "local" }) : supabase.auth.signOut());
  return NextResponse.redirect(new URL(inactive ? "/login?reason=inactive" : "/login", request.url), { status: 303 });
}
