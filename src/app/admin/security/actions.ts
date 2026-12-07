"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor, clientInfo } from "@/lib/admin";

// Every action is a Super Admin database function: the database checks the role, a fresh sign-in, and writes the audit record.
const HERE = "/admin/security";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(err: unknown, msg: string, hash = ""): never {
  revalidatePath(HERE);
  if (err) adminRedirectFor(err, HERE);
  redirect(`${HERE}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}${hash}`);
}
const perms = (f: FormData) => f.getAll("perm").map(String).filter((p) => ["accounts", "billing", "content", "support"].includes(p));

export async function inviteAdmin(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_invite", { p_email: v(f, "email"), p_role: v(f, "role"), p_permissions: perms(f) });
  if (!error && data) {
    const { origin } = await clientInfo();
    // Shown once on the next page load, never put in the URL.
    (await cookies()).set("mavs_invite_link", `${v(f, "email")}|${origin}/mavs-admin/accept?token=${data}`, { httpOnly: true, secure: true, sameSite: "strict", path: HERE, maxAge: 120 });
  }
  done(error, "Invite created. Copy the link below and send it to them yourself. It works once and expires in 7 days.", "#invite");
}
export async function revokeInvite(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_invite_revoke", { p_id: v(f, "id") })).error, "Invite cancelled.", "#invite");
}
export async function setMember(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_set_member", { p_user: v(f, "user"), p_role: v(f, "role"), p_permissions: perms(f) })).error, "Role and permissions saved.", "#admins");
}
export async function revokeAdmin(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_revoke", { p_user: v(f, "user"), p_reason: v(f, "reason") })).error, "Admin access revoked. They were signed out everywhere.", "#admins");
}
export async function restoreAdmin(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_restore", { p_user: v(f, "user") })).error, "Admin access restored.", "#admins");
}
export async function resetMfa(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_reset_mfa", { p_user: v(f, "user"), p_reason: v(f, "reason") })).error, "Authenticator removed. They'll set up a new one at their next sign-in.", "#admins");
}
export async function endSession(f: FormData) {
  const sb = await createClient();
  const current = v(f, "current") === "1";
  const { error } = await sb.rpc("admin_end_session", { p_session: v(f, "id") });
  if (!error && current) redirect("/mavs-admin/login?msg=" + encodeURIComponent("You were signed out of this device."));
  done(error, "Session ended.", "#sessions");
}
export async function signOutAll(f: FormData) {
  const sb = await createClient();
  const user = v(f, "user") || null;
  const { error } = await sb.rpc("admin_sign_out_all", { p_user: user });
  if (!error && !user) redirect("/mavs-admin/login?msg=" + encodeURIComponent("You were signed out of all devices."));
  done(error, "Signed out of all their devices.", "#admins");
}
export async function setMfaRequired(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  done((await sb.rpc("admin_set_mfa_required", { p_on: on })).error, on ? "Two-step sign-in is now required for every administrator." : "Two-step sign-in is no longer required.");
}
export async function ackAlert(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_alert_ack", { p_id: Number(v(f, "id")) })).error, "Alert marked as reviewed.", "#alerts");
}
