"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { emailLinkClient } from "@/lib/supabase/email-link";
import { headers } from "next/headers";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

// Every action calls an admin-only database function; the database refuses anyone who isn't a MyAVSpace admin.
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function back(f: FormData, err: unknown, msg: string): never {
  revalidatePath("/admin/signups");
  const keep = new URLSearchParams();
  for (const k of ["q", "cat", "approval", "status", "plan"]) if (v(f, `keep_${k}`)) keep.set(k, v(f, `keep_${k}`));
  if (err) {
    const k = new URLSearchParams(keep);
    adminRedirectFor(err, `/admin/signups${k.size ? `?${k}` : ""}`);
    keep.set("err", errMsg(err));
  } else keep.set("msg", msg);
  redirect(`/admin/signups?${keep}${v(f, "user") ? `#a-${v(f, "user")}` : ""}`);
}
// "2026-12-10T14:00" typed as Eastern time -> ISO timestamp
function etToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(local)) return null;
  const asUtc = new Date(`${local.length === 10 ? `${local}T23:59` : local}:00Z`);
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).formatToParts(asUtc).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = /GMT([+-]\d+)/.exec(tz);
  return new Date(asUtc.getTime() - (m ? Number(m[1]) : -5) * 3600_000).toISOString();
}
const dateOrNull = (x: string) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

export async function setApproval(f: FormData) {
  const sb = await createClient();
  const a = v(f, "approval");
  back(f, (await sb.rpc("admin_account_approval", { p_user: v(f, "user"), p_approval: a, p_note: v(f, "note") })).error,
    a === "approved" ? "Account approved." : a === "rejected" ? "Account rejected. It can't sign in." : "Account set to pending. It can't sign in until approved.");
}
export async function setBlocked(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  back(f, (await sb.rpc("admin_account_block", { p_user: v(f, "user"), p_blocked: on, p_reason: v(f, "reason") })).error, on ? "Account blocked. It's signed out and can't sign in." : "Account unblocked.");
}
export async function setSuspended(f: FormData) {
  const sb = await createClient(); const until = v(f, "until");
  const iso = until ? etToIso(until) : null;
  if (until && !iso) back(f, "Pick a valid end date", "");
  back(f, (await sb.rpc("admin_account_suspend", { p_user: v(f, "user"), p_until: iso, p_reason: v(f, "reason") })).error, iso ? "Account suspended." : "Account reactivated.");
}
export async function updateAccount(f: FormData) {
  const sb = await createClient();
  back(f, (await sb.rpc("admin_account_update", { p_user: v(f, "user"), p_full_name: v(f, "full_name"), p_phone: v(f, "phone"), p_city: v(f, "city"),
    p_role_title: v(f, "role_title"), p_internal_staff: v(f, "internal_staff") === "1", p_admin_note: v(f, "admin_note"), p_org_name: v(f, "org_name") })).error, "Account saved.");
}
export async function setPlan(f: FormData) {
  const sb = await createClient();
  back(f, (await sb.rpc("admin_set_plan", { p_payer: v(f, "payer"), p_plan: v(f, "plan"), p_status: v(f, "plan_status") || "active",
    p_renews_on: dateOrNull(v(f, "renews_on")), p_trial_ends: dateOrNull(v(f, "trial_ends")), p_expires_on: dateOrNull(v(f, "expires_on")) })).error,
    v(f, "plan") === "none" ? "Plan removed." : "Membership saved. Billing is off, so nothing is charged.");
}
export async function setAutoApprove(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  back(f, (await sb.rpc("admin_set_auto_approve", { p_on: on })).error, on ? "New accounts are approved automatically." : "New accounts now wait for your approval.");
}

// Company admins confirming a coworker who asked to join (used by /team; unchanged).
export async function decideSignup(f: FormData) {
  const sb = await createClient();
  const approve = v(f, "approve") === "1";
  const dest = v(f, "back") === "/team" ? "/team" : "/admin/signups";
  const { error } = await sb.rpc("decide_signup", { p_id: v(f, "id"), p_approve: approve, p_role: v(f, "role") || "member", p_reason: v(f, "reason") });
  revalidatePath(dest);
  redirect(`${dest}?${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(approve
    ? `Approved. ${v(f, "email")} can now sign in on the sign-in page with that email.`
    : "Request declined.")}`}`);
}

export async function setApprovalRule(f: FormData) {
  const sb = await createClient();
  back(f, (await sb.rpc("admin_set_approval_rule", { p_category: v(f, "category"), p_rule: v(f, "rule") })).error,
    v(f, "rule") === "manual" ? "New accounts of this type now wait for approval." : "New accounts of this type are approved automatically.");
}
export async function verifyCompany(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  back(f, (await sb.rpc("admin_company_verify", { p_org: v(f, "org"), p_verified: on, p_note: v(f, "note") })).error, on ? "Company marked verified." : "Company verification removed.");
}

// Super Admins: full access without the emailed link, for someone they know owns the address. Needs a reason; audited.
export async function markEmailVerified(f: FormData) {
  const sb = await createClient();
  back(f, (await sb.rpc("admin_mark_email_verified", { p_user: v(f, "user"), p_reason: v(f, "reason") })).error, "Email marked verified. They need to sign in again, then they have full access.");
}
// Emails the person a reset link. Nobody at MyAVSpace ever sees or sets the password. Audited.
export async function sendPasswordReset(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_password_reset_target", { p_user: v(f, "user") });
  if (error || typeof data !== "string") return back(f, error ?? "Account not found", "");
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const sent = await emailLinkClient().auth.resetPasswordForEmail(data, { redirectTo: `${origin}/auth/callback?next=/reset-password` });
  back(f, sent.error, `Password reset link sent to ${data}.`);
}
