"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { emailLinkClient } from "@/lib/supabase/email-link";
import { completeEmailVerification } from "@/lib/email-verification";

const back = (q: Record<string, string>) => redirect(`/verify-email?${new URLSearchParams(q)}`);

// Email a fresh link (and a code, if the email template shows one) to the signed-in person's own address. Never creates an account.
export async function sendVerificationCode() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) redirect("/login");
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const { error } = await emailLinkClient().auth.signInWithOtp({ email: user.email, options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` } });
  if (error) back({ err: /rate|seconds|too many/i.test(error.message) ? "Wait a minute before asking for another email." : "We couldn't send the email just now. Try again in a minute." });
  back({ sent: "1" });
}

// The code from the email plus the account's password: both proofs in one step.
export async function verifyEmailCode(form: FormData) {
  const code = String(form.get("code") ?? "").replace(/\s+/g, "");
  const password = String(form.get("password") ?? "");
  if (!/^\d{6,10}$/.test(code)) back({ err: "Enter the code from the email (numbers only)." });
  if (!password) back({ err: "Enter your password too." });
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) redirect("/login");
  const email = user.email;
  const otp = await sb.auth.verifyOtp({ email, token: code, type: "email" });
  if (otp.error) back({ err: "That code is wrong or has expired. Ask for a new one." });
  const r = await completeEmailVerification(sb, email, password);
  if (!r.ok) back({ err: r.error });
  redirect(`/?msg=${encodeURIComponent("Email verified. You now have full access.")}`);
}
