"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { paramsFrom } from "@/lib/batch";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// One account: the same database path as bulk changes (preview, checks, history, notice), applied at once or on a date.
export async function singleMembership(f: FormData) {
  const payer = v(f, "payer"); const action = v(f, "action"); const here = `/admin/memberships/${payer}`;
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_membership_action", {
    p_payer: payer, p_action: action, p_params: paramsFrom(action, f), p_reason: v(f, "reason"), p_effective_on: v(f, "effective_on") || null,
  });
  revalidatePath(here); revalidatePath("/admin/memberships");
  if (error) { adminRedirectFor(error, here); redirect(`${here}?err=${encodeURIComponent(errMsg(error))}`); }
  const st = (data as { status?: string } | null)?.status;
  redirect(`${here}?msg=${encodeURIComponent(st === "scheduled" ? "Scheduled for the effective date." : "Saved. The account was notified where it matters.")}`);
}
