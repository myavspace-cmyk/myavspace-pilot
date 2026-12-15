"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { cspMode, mediaUrlAllowed, parseMediaHosts } from "@/lib/csp";

// Advertising admin. Every function is checked in the database (Advertising permission) and audited.
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => (v(f, k) === "" ? null : Number(v(f, k)));
const list = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);
function done(back: string, err: unknown, msg: string): never {
  revalidatePath("/admin/ads");
  const [path, hash] = back.split("#");
  if (err) adminRedirectFor(err, path);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}${hash ? `#${hash}` : ""}`);
}

export async function saveAdvertiser(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_advertiser_save", { p_id: v(f, "id") || null, p_company: v(f, "company"), p_industry: v(f, "industry"),
    p_website: v(f, "website"), p_billing_email: v(f, "billing_email"), p_notes: v(f, "notes") });
  done(error ? (v(f, "back") || "/admin/ads") : `/admin/ads/advertisers/${data}`, error, v(f, "id") ? "Advertiser saved." : "Advertiser added as pending. Approve it before its campaigns can run.");
}
export async function advertiserStatus(f: FormData) {
  const sb = await createClient(); const st = v(f, "status");
  done(`/admin/ads/advertisers/${v(f, "id")}`, (await sb.rpc("admin_advertiser_status", { p_id: v(f, "id"), p_status: st, p_reason: v(f, "reason") })).error,
    st === "approved" ? "Advertiser approved." : st === "suspended" ? "Advertiser suspended; its running campaigns were paused." : `Advertiser marked ${st}.`);
}
export async function saveContact(f: FormData) {
  const sb = await createClient(); const a = v(f, "advertiser");
  done(`/admin/ads/advertisers/${a}#contacts`, (await sb.rpc("admin_advertiser_contact", { p_advertiser: a, p_id: v(f, "id") || null, p_name: v(f, "name"),
    p_role: v(f, "role"), p_email: v(f, "email"), p_phone: v(f, "phone"), p_remove: v(f, "remove") === "1" })).error, v(f, "remove") === "1" ? "Contact removed." : "Contact saved.");
}
export async function saveAgreement(f: FormData) {
  const sb = await createClient(); const a = v(f, "advertiser");
  done(`/admin/ads/advertisers/${a}#agreements`, (await sb.rpc("admin_ad_agreement_save", { p_id: v(f, "id") || null, p_advertiser: a, p_package: v(f, "package") || null,
    p_title: v(f, "title"), p_model: v(f, "model"), p_rate: n(f, "rate") ?? 0, p_quantity: n(f, "quantity") ?? 1, p_discount: n(f, "discount") ?? 0,
    p_starts: v(f, "starts_on") || null, p_ends: v(f, "ends_on") || null, p_terms: v(f, "terms"), p_status: v(f, "status") || "draft", p_signed: v(f, "signed_on") || null })).error, "Agreement saved.");
}
export async function createInvoice(f: FormData) {
  const sb = await createClient(); const a = v(f, "advertiser");
  done(`/admin/ads/advertisers/${a}#invoices`, (await sb.rpc("admin_ad_invoice_save", { p_advertiser: a, p_agreement: v(f, "agreement") || null, p_amount: n(f, "amount"),
    p_issued: v(f, "issued_on") || null, p_due: v(f, "due_on") || null, p_note: v(f, "note") })).error, "Invoice created as a draft. Nothing is charged automatically.");
}
export async function invoiceStatus(f: FormData) {
  const sb = await createClient(); const a = v(f, "advertiser"); const st = v(f, "status");
  done(`/admin/ads/advertisers/${a}#invoices`, (await sb.rpc("admin_ad_invoice_status", { p_id: v(f, "id"), p_status: st, p_ref: v(f, "ref"), p_paid_on: v(f, "paid_on") || null })).error,
    st === "paid" ? "Payment recorded." : `Invoice marked ${st}.`);
}
export async function savePackage(f: FormData) {
  const sb = await createClient();
  done("/admin/ads#packages", (await sb.rpc("admin_ad_package_save", { p_id: v(f, "id") || null, p_name: v(f, "name"), p_model: v(f, "model"), p_price: n(f, "price") ?? 0,
    p_placements: list(f, "placements"), p_description: v(f, "description"), p_active: f.get("active") === "1" })).error, "Package saved.");
}
export async function savePlacement(f: FormData) {
  const sb = await createClient();
  done("/admin/ads#placements", (await sb.rpc("admin_placement_save", { p_key: v(f, "key"), p_name: v(f, "name"), p_enabled: f.get("enabled") === "1",
    p_dw: n(f, "dw"), p_dh: n(f, "dh"), p_mw: n(f, "mw"), p_mh: n(f, "mh") })).error, "Placement saved.");
}
export async function saveCampaign(f: FormData) {
  const sb = await createClient();
  const p = {
    advertiser_id: v(f, "advertiser_id"), agreement_id: v(f, "agreement_id"), name: v(f, "name"), headline: v(f, "headline"), body: v(f, "body"), cta_label: v(f, "cta_label"),
    url: v(f, "url"), logo_url: v(f, "logo_url"), image_url: v(f, "image_url"), mobile_image_url: v(f, "mobile_image_url"), video_url: v(f, "video_url"),
    placements: list(f, "placements"), starts_on: v(f, "starts_on"), ends_on: v(f, "ends_on"), priority: v(f, "priority"), weight: v(f, "weight"),
    max_impressions: v(f, "max_impressions"), freq_cap_day: v(f, "freq_cap_day"), pricing_model: v(f, "pricing_model"), rate: v(f, "rate"), budget: v(f, "budget"),
    target_categories: list(f, "t_cat"), target_plans: list(f, "t_plan"), target_departments: list(f, "t_dept"), target_positions: list(f, "t_pos"),
    target_markets: v(f, "t_markets").split(",").map((x) => x.trim()).filter(Boolean), target_industries: v(f, "t_industries").split(",").map((x) => x.trim()).filter(Boolean),
  };
  const id = v(f, "id");
  // With the content security policy on, creatives must come from storage (upload) or an approved host
  // (MAVS_CSP_MEDIA_HOSTS); anything else would be blocked in members' browsers. No check while the policy is off.
  if (cspMode() !== "off") {
    const opts = { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, mediaHosts: parseMediaHosts() };
    const bad = [p.logo_url, p.image_url, p.mobile_image_url, p.video_url].find((u) => !mediaUrlAllowed(u, opts));
    if (bad) done("/admin/ads#campaigns", { message: "Upload the creative, or use a link from an approved media host. Links from other sites are blocked by the site's security policy." }, "");
  }
  const { data, error } = await sb.rpc("admin_campaign_save", { p_id: id || null, p });
  done(error ? `/admin/ads/campaigns/${id || "new"}` : `/admin/ads/campaigns/${data}`, error, "Campaign saved.");
}
export async function campaignStatus(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const st = v(f, "status");
  done(`/admin/ads/campaigns/${id}`, (await sb.rpc("admin_campaign_status", { p_id: id, p_status: st })).error,
    st === "active" ? "Campaign is running for free members on its placements." : `Campaign ${st}.`);
}
export async function duplicateCampaign(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_campaign_duplicate", { p_id: v(f, "id") });
  done(error ? `/admin/ads/campaigns/${v(f, "id")}` : `/admin/ads/campaigns/${data}`, error, "Copied as a draft.");
}
