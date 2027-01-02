"use server";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { SIGN_IN_HANDOFF_COOKIE, SIGN_IN_HANDOFF_OPTIONS } from "@/lib/auto-logout";
import { createClient } from "@/lib/supabase/server";
import { emailLinkClient } from "@/lib/supabase/email-link";
import { PROVIDERS, configuredProviders, type ProviderId } from "@/lib/auth-providers";
import { completeEmailVerification, isEmailVerified } from "@/lib/email-verification";

const back = (q: Record<string, string>, page = "/login") => redirect(`${page}?${new URLSearchParams(q)}`);
// A company sign-in link (/login/<link>) sends its forms with "from", so messages return to that same page.
const fromPage = (form: FormData) => { const f = String(form.get("from") ?? ""); return /^\/login\/[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(f) ? f : "/login"; };
const origin = async () => { const h = await headers(); return h.get("origin") ?? `https://${h.get("host")}`; };

export async function signInWithPassword(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const page = fromPage(form);
  const password = String(form.get("password") ?? "");
  if (!email.includes("@")) back({ err: "Enter the email you joined with.", email }, page);
  if (!password) back({ err: "Enter your password, or use “Email me a sign-in link”.", email }, page);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) back({ err: /confirm/i.test(error.message) ? "Confirm your email first: use the link we sent you." : "Email or password is wrong.", email }, page);
  (await cookies()).set(SIGN_IN_HANDOFF_COOKIE, "1", SIGN_IN_HANDOFF_OPTIONS);
  // Not verified yet: say so now, instead of leaving them wondering why their company is missing. They can skip it.
  if (!(await isEmailVerified(supabase))) redirect("/verify-email");
  redirect("/");  // "/" sends each person to the right dashboard; blocked, suspended or unapproved accounts go to /account-status
}

export async function sendSignInLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const page = fromPage(form);
  if (!email.includes("@")) back({ err: "Enter your email.", email }, page);
  const supabase = await createClient();
  // Accounts are only created for emails that joined or were invited: a database rule rejects everyone else.
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: `${await origin()}/auth/callback` } });
  if (error) {
    const invite = /database error|invite/i.test(error.message);
    back({ err: invite ? "There's no account for that email yet. Sign up first." : error.message, email }, page);
  }
  back({ sent: "1", email }, page);
}

// Google / Apple / Microsoft through Supabase Auth. Only providers configured in Supabase AND turned on by an admin are accepted.
// New people still have to sign up first (the same database rule refuses unknown emails); account blocks and admin MFA still apply.
export async function signInWithProvider(form: FormData) {
  const provider = String(form.get("provider") ?? "") as ProviderId;
  if (!PROVIDERS.some((p) => p.id === provider)) back({ err: "That sign-in option isn't available." });
  const supabase = await createClient();
  const [{ data: look }, ready] = await Promise.all([supabase.rpc("landing_public"), configuredProviders()]);
  const on = (look as { login?: { providers?: Record<string, boolean> } } | null)?.login?.providers?.[provider];
  if (!on || !ready[provider]) back({ err: "That sign-in option isn't available yet." });
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${await origin()}/auth/callback` } });
  const url = data?.url;
  if (error || !url) return back({ err: "Couldn't start that sign-in. Try again, or use your email." });
  redirect(url);
}

// Forgot password: always the same answer, so the page never reveals whether an email has an account.
export async function requestPasswordReset(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) back({ err: "Enter the email you joined with.", email }, "/forgot-password");
  await emailLinkClient().auth.resetPasswordForEmail(email, { redirectTo: `${await origin()}/auth/callback?next=/reset-password` });
  back({ sent: "1", email }, "/forgot-password");
}

export async function setNewPassword(form: FormData) {
  const pw = String(form.get("password") ?? ""); const pw2 = String(form.get("password2") ?? "");
  if (pw.length < 8) back({ err: "Use at least 8 characters." }, "/reset-password");
  if (pw !== pw2) back({ err: "The two passwords don't match." }, "/reset-password");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) back({ err: "That reset link expired. Request a new one." }, "/forgot-password");
  const { error } = await supabase.auth.updateUser({ password: pw });
  // Finishing verification with the password they already chose at sign-up is fine: it is checked again below.
  const keeping = error?.code === "same_password" && !(await isEmailVerified(supabase));
  if (error && !keeping) back({ err: /weak|pwned|leaked|compromised/i.test(error.message) ? "That password is too easy to guess or has appeared in a data leak. Pick another." : error.message }, "/reset-password");
  // Reached from an emailed reset or sign-in link: that link plus the new password verifies the email, and signs out
  // anyone else who was signed in to this account.
  if (user!.email && !(await isEmailVerified(supabase))) {
    const r = await completeEmailVerification(supabase, user!.email, pw);
    if (r.ok) redirect(`/?msg=${encodeURIComponent("Password set and email verified.")}`);
    if (keeping) redirect(`/verify-email?${new URLSearchParams({ err: r.error })}`);
  }
  redirect(`/?msg=${encodeURIComponent("Password updated.")}`);
}
