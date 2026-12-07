"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const HERE = "/admin/promos";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => (v(f, k) === "" ? null : Number(v(f, k)));
function done(err: unknown, msg: string): never {
  revalidatePath(HERE);
  if (err) adminRedirectFor(err, HERE);
  redirect(`${HERE}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
export async function savePromo(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_promo_save", {
    p_id: v(f, "id") || null, p_code: v(f, "code"), p_description: v(f, "description"), p_kind: v(f, "kind"), p_value: n(f, "value"),
    p_duration_months: n(f, "duration"), p_trial_days: n(f, "trial_days") ?? 0, p_plan_codes: f.getAll("plans").map(String), p_categories: f.getAll("cats").map(String),
    p_starts_on: v(f, "starts_on") || null, p_ends_on: v(f, "ends_on") || null, p_max: n(f, "max"), p_new_only: f.get("new_only") === "1",
  })).error, v(f, "id") ? "Promo code saved." : "Promo code created. Members can enter it on Plans & Billing.");
}
export async function promoStatus(f: FormData) {
  const sb = await createClient(); const st = v(f, "status");
  done((await sb.rpc("admin_promo_status", { p_id: v(f, "id"), p_status: st })).error, st === "active" ? "Promo code is live." : st === "paused" ? "Promo code paused." : "Promo code archived.");
}
