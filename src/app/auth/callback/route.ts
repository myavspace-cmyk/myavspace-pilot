import { claimShareVisit } from "@/lib/share-claim";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SIGN_IN_HANDOFF_COOKIE, SIGN_IN_HANDOFF_OPTIONS } from "@/lib/auto-logout";
import { completeEmailVerification } from "@/lib/email-verification";

// Sign-in return address. With ?code= (PKCE) it must be the same browser that asked. Sign-up, verification and reset
// emails carry their keys after the # instead, which the browser keeps across this redirect, so they work anywhere.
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
    if (!error) {
      await claimShareVisit(supabase);
      // The link proved this inbox. Accounts without a password are verified now; accounts with one choose their
      // password next (that also takes the account back if someone else registered this email first).
      if (back !== "/reset-password") {
        const { data: { user } } = await supabase.auth.getUser();
        const r = user?.email ? await completeEmailVerification(supabase, user.email) : { ok: true as const };
        if (!r.ok && r.needsPassword) return NextResponse.redirect(`${origin}/reset-password?verify=1`);
      }
      const response = NextResponse.redirect(`${origin}${back}`);
      if (back === "/") response.cookies.set(SIGN_IN_HANDOFF_COOKIE, "1", SIGN_IN_HANDOFF_OPTIONS);
      return response;
    }
  }
  if (!code) return NextResponse.redirect(`${origin}/auth/finish`);
  return NextResponse.redirect(`${origin}/login?err=${encodeURIComponent("That sign-in link expired or was opened in a different browser. If you just signed up, log in with your password to finish. Otherwise request a new one here.")}`);
}
