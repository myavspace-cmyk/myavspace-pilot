import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Magic-link sign-in (PKCE). The link must be opened in the same browser that requested it.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Google / Apple / Microsoft refused by our sign-up rule (no MyAVSpace account for that email) or cancelled at the provider.
  const oauthErr = searchParams.get("error_description") ?? searchParams.get("error");
  if (oauthErr && !code) {
    const msg = /database error|invite/i.test(oauthErr) ? "There's no MyAVSpace account for that email yet. Sign up first, then you can use that sign-in."
      : /denied|cancel/i.test(oauthErr) ? "Sign-in was cancelled." : "That sign-in didn't work. Try again, or use your email.";
    return NextResponse.redirect(`${origin}/login?err=${encodeURIComponent(msg)}`);
  }
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    // Only admin-invite pages may be a return address (keeps this from becoming an open redirect).
    const next = searchParams.get("next") ?? "";
    const back = /^\/mavs-admin\/accept\?token=[a-f0-9]{1,64}$/.test(next) || next === "/reset-password" ? next : "/";
    if (!error) return NextResponse.redirect(`${origin}${back}`);
  }
  return NextResponse.redirect(`${origin}/login?err=${encodeURIComponent("That sign-in link expired or was opened in a different browser. Request a new one here.")}`);
}
