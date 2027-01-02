"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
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
  const keep = new URLSearchParams({ kind, name: v(f, "name"), email: v(f, "email"), phone: v(f, "phone"), city: v(f, "city"), company: v(f, "company"), ckind: v(f, "ckind"), q: v(f, "q"), org: v(f, "org"), note: v(f, "note") });
  const password = String(f.get("password") ?? "");
  if (password.length < 8 || password !== String(f.get("password2") ?? "")) {
    keep.set("err", "Use at least 8 characters and enter the same password twice.");
    redirect(`/signup?${keep}`);
  }
  const sb = await createClient();
  const { error } = await sb.rpc("submit_signup", {
    p_kind: kind, p_email: v(f, "email"), p_name: v(f, "name"), p_phone: v(f, "phone"), p_city: v(f, "city"),
    p_company: v(f, "company"), p_company_kind: v(f, "ckind"), p_org: /^[0-9a-f-]{36}$/i.test(v(f, "org")) ? v(f, "org") : null, p_note: v(f, "note"),
  });
  if (error) { keep.set("err", errMsg(error)); redirect(`/signup?${keep}`); }
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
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
