"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(back: string, error: unknown, msg: string): never {
  if (error) adminRedirectFor(error, back);
  revalidatePath("/admin/profiles", "layout");
  redirect(`${back}${back.includes("?") ? "&" : "?"}${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(msg)}`}`);
}

export async function setProfileFlags(f: FormData) {
  const sb = await createClient();
  const p: Record<string, unknown> = {};
  if (f.has("account_verified")) p.account_verified = v(f, "account_verified") === "1";
  if (f.has("background_check")) p.background_check = v(f, "background_check");
  if (f.has("visibility_cap")) p.visibility_cap = v(f, "visibility_cap");
  const { error } = await sb.rpc("admin_profile_set", { p_user: v(f, "user"), p, p_reason: v(f, "reason") });
  done(v(f, "back") || "/admin/profiles", error, "Saved and added to the audit history.");
}

export async function saveProfileConfig(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_profile_config_save", { p: {
    default_cover: v(f, "default_cover"), required_fields: f.getAll("required").map(String), completion_items: f.getAll("completion").map(String),
    paid_features: f.getAll("paid").map(String), free_portfolio_limit: v(f, "free_portfolio_limit") } });
  done("/admin/profiles?view=settings", error, "Profile settings saved.");
}

export async function saveCatalogCert(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_cert_catalog_save", { p_id: v(f, "id") || null, p_name: v(f, "name"), p_issuer: v(f, "issuer"),
    p_category: v(f, "category") === "__new" ? v(f, "new_category") : v(f, "category"), p_safety: f.get("safety") === "on", p_active: f.has("id") ? f.get("active") === "on" : true });
  done("/admin/profiles?view=certs", error, "Certification catalog updated.");
}

export async function hideReview(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_review_hide", { p_id: v(f, "id"), p_hide: v(f, "hide") === "1", p_reason: v(f, "reason") });
  done(v(f, "back") || "/admin/profiles", error, v(f, "hide") === "1" ? "Review hidden." : "Review restored.");
}


// Create a draft using the existing communications approval and delivery workflow.
export async function emailTechnician(f: FormData) {
  const sb = await createClient();
  const id = v(f, "id");
  const email = v(f, "email").toLowerCase();
  const fail = (message: string): never => redirect("/admin/profiles?" + new URLSearchParams({ err: message }));
  if (!id || !email || email.length > 254) fail("Technician email unavailable.");
  const { data: profiles, error: lookupError } = await sb.rpc("admin_profiles", { p_q: email, p_filter: "" });
  if (lookupError) fail("Could not verify the technician.");
  const technician = (Array.isArray(profiles) ? profiles : []).find(
    (p: { id: string; email: string }) => p.id === id && p.email?.toLowerCase() === email
  );
  if (!technician) fail("Technician not found. Refresh and try again.");
  const { data: draftId, error } = await sb.rpc("admin_comm_save", { p_id: null, p: {
    subject: "Message to technician", category: "service", body: "", channels: ["email"],
    audience: { emails: [email] },
  } });
  if (error || !draftId) fail("Could not create the email draft. Check communications access.");
  redirect(`/admin/comms/${draftId}`);
}
