"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

function done(r: { error: unknown }, msg: string): never {
  revalidatePath("/plans");
  redirect(`/plans?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function choosePlan(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("choose_sandbox_plan", { p_plan: String(f.get("plan") ?? ""), p_interval: String(f.get("interval") ?? "") || "month" }), "Plan changed in the sandbox. No card was charged.");
}
export async function cancelPlan() {
  const sb = await createClient();
  done(await sb.rpc("cancel_sandbox_plan"), "Plan canceled in the sandbox.");
}
export async function redeemPromo(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("redeem_promo", { p_code: String(f.get("code") ?? "") });
  const msg = typeof data === "string" ? data : "";
  if (!error && msg.startsWith("error: ")) done({ error: { message: msg.slice(7) } }, "");
  done({ error }, `Promo code ${msg} applied. Billing is off, so it shows on your next invoice once payments start.`);
}
