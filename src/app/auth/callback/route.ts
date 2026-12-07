import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Magic-link sign-in (PKCE). The link must be opened in the same browser that requested it.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    // Only admin-invite pages may be a return address (keeps this from becoming an open redirect).
    const next = searchParams.get("next") ?? "";
    const back = /^\/mavs-admin\/accept\?token=[a-f0-9]{1,64}$/.test(next) ? next : "/";
    if (!error) return NextResponse.redirect(`${origin}${back}`);
  }
  return NextResponse.redirect(`${origin}/login?err=${encodeURIComponent("That sign-in link expired or was opened in a different browser. Request a new one here.")}`);
}
