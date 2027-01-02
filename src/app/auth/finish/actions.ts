"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { emailLinkClient } from "@/lib/supabase/email-link";
import { completeEmailVerification, isEmailVerified } from "@/lib/email-verification";
import { claimShareVisit } from "@/lib/share-claim";
import { SIGN_IN_HANDOFF_COOKIE, SIGN_IN_HANDOFF_OPTIONS } from "@/lib/auto-logout";

// Whose link is this, and is someone else signed in here? Signs nobody in.
export async function checkEmailLink(access: string): Promise<{ email: string; current: string | null } | null> {
  const { data, error } = await emailLinkClient().auth.getUser(String(access ?? ""));
  if (error || !data.user?.email) return null;
  const { data: { user } } = await (await createClient()).auth.getUser();
  return { email: data.user.email, current: user?.email ?? null };
}

// Signs this browser in with the link, then goes on to the password step (the second proof) or the reset page.
export async function continueFromLink(access: string, refresh: string, type: string): Promise<{ error: string } | undefined> {
  const sb = await createClient();
  const { data, error } = await sb.auth.setSession({ access_token: String(access ?? ""), refresh_token: String(refresh ?? "") });
  const email = data?.user?.email;
  if (error || !email) return { error: "That link expired or was already used. Log in, or ask for a new one." };
  await claimShareVisit(sb);
  if (type === "recovery") redirect("/reset-password");
  if (!(await isEmailVerified(sb))) {
    const r = await completeEmailVerification(sb, email);
    if (!r.ok) redirect(r.needsPassword ? "/reset-password?verify=1" : `/verify-email?${new URLSearchParams({ err: r.error })}`);
  }
  (await cookies()).set(SIGN_IN_HANDOFF_COOKIE, "1", SIGN_IN_HANDOFF_OPTIONS);
  redirect("/");
}
