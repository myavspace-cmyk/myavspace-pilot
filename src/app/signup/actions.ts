"use server";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { configuredProviders } from "@/lib/auth-providers";
import { createClient } from "@/lib/supabase/server";
import { emailLinkClient } from "@/lib/supabase/email-link";
import { claimShareVisit } from "@/lib/share-claim";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Public: anyone signed out can join. Companies and freelancers are set up at once; coworkers wait for their company's admin.
export async function submitSignup(f: FormData) {
  const kind = v(f, "kind");
  // a hidden field real people never fill in; bots often do
  if (v(f, "website")) redirect("/signup?sent=1");
  const method = v(f, "method") || "password";
  const provider = method === "google" || method === "apple" ? method : null;
  const keep = new URLSearchParams({ kind, method, name: v(f, "name"), email: v(f, "email"), phone: v(f, "phone"), city: v(f, "city"), company: v(f, "company"), ckind: v(f, "ckind"), q: v(f, "q"), org: v(f, "org"), note: v(f, "note") });
  const password = String(f.get("password") ?? "");
  if (method !== "password" && !provider) {
    keep.set("err", "Choose a supported sign-in method.");
    redirect(`/signup?${keep}`);
  }
  if (!provider && (password.length < 8 || password !== String(f.get("password2") ?? ""))) {
    keep.set("err", "Use at least 8 characters and enter the same password twice.");
    redirect(`/signup?${keep}`);
  }
  const sb = await createClient();
  if (provider) {
    const [ready, { data: landing }] = await Promise.all([configuredProviders(), sb.rpc("landing_public")]);
    const enabled = (landing as { login?: { providers?: Record<string, boolean> } } | null)?.login?.providers;
    if (!ready[provider] || !enabled?.[provider]) {
      keep.set("err", "This sign-in option is currently unavailable.");
      redirect(`/signup?${keep}`);
    }
  }
  const { error } = await sb.rpc("submit_signup", {
    p_kind: kind, p_email: v(f, "email"), p_name: v(f, "name"), p_phone: v(f, "phone"), p_city: v(f, "city"),
    p_company: v(f, "company"), p_company_kind: v(f, "ckind"), p_org: /^[0-9a-f-]{36}$/i.test(v(f, "org")) ? v(f, "org") : null, p_note: v(f, "note"),
  });
  if (error) { keep.set("err", errMsg(error)); redirect(`/signup?${keep}`); }
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  if (provider) {
    const { data, error: oauthError } = await sb.auth.signInWithOAuth({
      provider, options: { redirectTo: `${origin}/auth/callback` },
    });
    if (oauthError || !data.url) {
      keep.set("err", "Could not start sign-in. Please try again.");
      redirect(`/signup?${keep}`);
    }
    (await cookies()).set("social_signup_email", v(f, "email").toLowerCase(), {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
      path: "/auth/callback", maxAge: 600,
    });
    redirect(data.url);
  }
  const { data, error: signupError } = await emailLinkClient().auth.signUp({
    email: v(f, "email").toLowerCase(),
    password,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });
  if (signupError) {
    keep.set("err", signupError.message);
    redirect(`/signup?${keep}`);
  }
  if (data.session) {
    await sb.auth.setSession(data.session);
    await claimShareVisit(sb);
    // Freelancers can enter the app immediately. Sensitive actions still require email verification.
    if (kind === "freelancer") redirect("/");
    // Signed in for basic use straight away; the emailed link unlocks the rest (/verify-email).
    await emailLinkClient().auth.signInWithOtp({ email: v(f, "email").toLowerCase(), options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` } });
    redirect("/verify-email?sent=1");
  }
  // Confirmation may still be enabled or this email may already have an account.
  redirect(`/signup?sent=1&kind=${encodeURIComponent(kind)}`);
}

