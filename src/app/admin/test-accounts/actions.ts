"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { featureOn } from "@/lib/flags";
import { TEST_KEYS } from "@/lib/test-accounts";

// Test accounts (supabase/functions/test-accounts). The edge function checks the admin's role, permission and fresh
// sign-in, writes the audit record, and only ever signs in to a sample account. Nothing here touches a real account.
const HERE = "/admin/test-accounts";
const back = (q: Record<string, string>): never => redirect(`${HERE}?${new URLSearchParams(q)}`);

async function call(body: object) {
  const sb = await createClient();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) redirect("/login");
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/test-accounts`, {
    method: "POST", cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const j = (await r?.json().catch(() => ({}))) as { error?: string; token_hash?: string; made?: string[] } | undefined;
  if (!r) return { sb, error: "Couldn't reach the test account service. Try again." };
  if (r.status === 428 || /REAUTH_REQUIRED/.test(j?.error ?? "")) adminRedirectFor("REAUTH_REQUIRED", HERE);
  if (!r.ok) adminRedirectFor(j?.error ?? "", HERE);
  return { sb, error: r.ok ? null : j?.error || "That didn't work. Try again.", data: j };
}

export async function setupTestAccounts() {
  if (!featureOn("test_accounts")) redirect("/");
  const { error, data } = await call({ action: "setup" });
  revalidatePath(HERE);
  if (error) back({ err: error });
  back({ msg: data?.made?.length ? `Set up ${data.made.length} test account${data.made.length === 1 ? "" : "s"}.` : "All test accounts are already set up." });
}

export async function switchToTestAccount(f: FormData) {
  if (!featureOn("test_accounts")) redirect("/");
  const key = String(f.get("key") ?? "");
  if (!TEST_KEYS.includes(key as (typeof TEST_KEYS)[number])) back({ err: "Choose a test account." });
  const { sb, error, data } = await call({ action: "switch", key });
  if (error || !data?.token_hash) back({ err: error ?? "Couldn't start the test sign-in." });
  // Leave the admin session completely, then sign in as the sample account. Coming back means signing in again.
  await sb.auth.signOut({ scope: "local" });
  const { error: otpErr } = await sb.auth.verifyOtp({ token_hash: data!.token_hash!, type: "magiclink" });
  if (otpErr) redirect(`/login?${new URLSearchParams({ err: "The test sign-in didn't complete. Sign in again and retry." })}`);
  redirect("/");
}
