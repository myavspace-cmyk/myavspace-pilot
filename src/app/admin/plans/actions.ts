"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { aiOfferFields, aiPlanFields } from "@/lib/ai-plan";

const HERE = "/admin/plans";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => (v(f, k) === "" ? null : Number(v(f, k)));
function done(err: unknown, msg: string, hash = ""): never {
  revalidatePath(HERE); revalidatePath("/plans");
  if (err) adminRedirectFor(err, HERE);
  redirect(`${HERE}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}${hash}`);
}

export async function savePlan(f: FormData) {
  const sb = await createClient();
  const limits: Record<string, number> = {};
  const ai = aiPlanFields(f);
  if (!ai.ok) redirect(`${HERE}?err=${encodeURIComponent("Enter valid AI allowances and select an AI level.")}`);
  Object.assign(limits, ai.limits);
  const offers = aiOfferFields(f);
  if (!offers.ok) redirect(`${HERE}?err=${encodeURIComponent("Complete each AI offer with valid minutes, price and expiry where required.")}`);
  Object.assign(limits, offers.limits);
  for (const k of ["seats", "extra_seat", "active_events"]) if (v(f, k) !== "") limits[k] = Number(v(f, k));
  const feeType = v(f, "fee_type");
  const { data, error } = await sb.rpc("admin_plan_save", {
    p_code: v(f, "code") || null, p_new: v(f, "new") === "1", p_acct: v(f, "acct"), p_name: v(f, "name"), p_description: v(f, "description"),
    p_monthly: n(f, "monthly") ?? 0, p_annual: n(f, "annual"), p_pct: n(f, "pct") ?? 0, p_trial_days: n(f, "trial_days") ?? 0,
    p_features: v(f, "features").split("\n").map((x) => x.trim()).filter(Boolean), p_limits: limits, p_ad_free: f.get("ad_free") === "1",
    p_markets: v(f, "markets").split(",").map((x) => x.trim()).filter(Boolean), p_promo: f.get("promo") === "1", p_promo_ends: v(f, "promo_ends") || null,
    p_booking_fee: feeType ? { type: feeType, value: n(f, "fee_value") ?? 0 } : {}, p_sort: n(f, "sort") ?? 0,
  });
  done(error, v(f, "new") === "1" ? "Plan created as a draft. Publish it when it's ready." : "Plan saved. Existing subscribers keep the price they're on.", data ? `#p-${data}` : "");
}
export async function duplicatePlan(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_plan_duplicate", { p_code: v(f, "code") });
  done(error, "Copied as a draft.", data ? `#p-${data}` : "");
}
export async function setPlanStatus(f: FormData) {
  const sb = await createClient(); const st = v(f, "status");
  done((await sb.rpc("admin_plan_status", { p_code: v(f, "code"), p_status: st })).error,
    st === "active" ? "Published: members can choose it." : st === "archived" ? "Archived: no new sign-ups; current subscribers keep it." : "Moved back to draft.", `#p-${v(f, "code")}`);
}
export async function schedulePrice(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_plan_schedule_price", {
    p_code: v(f, "code"), p_monthly: n(f, "monthly") ?? 0, p_annual: n(f, "annual"), p_pct: n(f, "pct") ?? 0,
    p_effective_on: v(f, "effective_on"), p_existing: f.get("existing") === "1", p_note: v(f, "note"),
  })).error, "Price change scheduled.", "#changes");
}
export async function cancelPrice(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_plan_cancel_price", { p_id: v(f, "id") })).error, "Scheduled price change cancelled.", "#changes");
}
