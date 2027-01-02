import { claimShareVisit } from "@/lib/share-claim";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SIGN_IN_HANDOFF_COOKIE, SIGN_IN_HANDOFF_OPTIONS } from "@/lib/auto-logout";
import { completeEmailVerification } from "@/lib/email-verification";

// PKCE callbacks must return to the browser that started the flow.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const signupEmail = request.cookies.get("social_signup_email")?.value;
  const go = (path: string) => {
    const response = NextResponse.redirect(`${origin}${path}`);
    if (signupEmail) response.cookies.set("social_signup_email", "", { path: "/auth/callback", maxAge: 0 });
    return response;
  };
  const oauthErr = searchParams.get("error_description") ?? searchParams.get("error");
  if (oauthErr && !code) {
    const msg = /database error|invite/i.test(oauthErr) ? "There's no MyAVSpace account for that email yet. Sign up first."
      : /denied|cancel/i.test(oauthErr) ? "Sign-in was cancelled." : "That sign-in didn't work. Try again, or use your email.";
    return go(`/${signupEmail ? "signup" : "login"}?err=${encodeURIComponent(msg)}`);
  }
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    const next = searchParams.get("next") ?? "";
    const back = /^\/mavs-admin\/accept\?token=[a-f0-9]{1,64}$/.test(next) || next === "/reset-password" ? next : "/";
    if (!error) {
      const { data: { user } } = await supabase.auth.getUser();
      if (signupEmail && user?.email?.toLowerCase() !== signupEmail.toLowerCase()) {
        await supabase.auth.signOut({ scope: "local" });
        return go(`/signup?err=${encodeURIComponent("The provider email didn't match the email you entered. Try again with the same address. For Apple, choose Share My Email.")}`);
      }
      if (back !== "/reset-password") {
        const { data: social, error: socialError } = await supabase.rpc("complete_social_email_verification");
        if (socialError) {
          await supabase.auth.signOut({ scope: "local" });
          return go(`/login?err=${encodeURIComponent("Sign-in could not be completed. Please try again.")}`);
        }
        if (social === "email_required") return go("/verify-email");
        if (social === "not_social") {
          const r = user?.email ? await completeEmailVerification(supabase, user.email) : { ok: true as const };
          if (!r.ok && r.needsPassword) return go("/reset-password?verify=1");
        }
      }
      await claimShareVisit(supabase);
      const response = go(back);
      if (back === "/") response.cookies.set(SIGN_IN_HANDOFF_COOKIE, "1", SIGN_IN_HANDOFF_OPTIONS);
      return response;
    }
  }
  if (!code) return go("/auth/finish");
  return go(`/login?err=${encodeURIComponent("That sign-in link expired or was opened in a different browser. Please request a new one.")}`);
}
