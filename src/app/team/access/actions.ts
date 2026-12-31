"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { ACCESS, validateChange, isMissingDb } from "@/lib/access-admin";

const back = (q: string) => redirect(`/team/access?${q}`);

// Grant or revoke finance / payroll access. Off unless access_admin is switched on. Checked here for a clear message,
// then enforced again by the database function (admin of that company, never oneself, reason required, members only).
export async function changeAccess(f: FormData) {
  if (!featureOn("access_admin")) redirect("/team");
  const s = await requireUser({ shell: false });
  const c = { kind: String(f.get("kind") ?? ""), org: String(f.get("org") ?? ""), user: String(f.get("user") ?? ""),
    on: f.get("on") === "1", reason: String(f.get("reason") ?? "") };
  const adminOrgs = s.memberships.filter((m) => m.role === "admin").map((m) => ({ org_id: m.org_id, kind: m.orgs?.kind ?? "" }));
  const bad = validateChange(c, s.user.id, adminOrgs);
  if (bad) back(`err=${encodeURIComponent(bad)}`);
  const kind = c.kind as keyof typeof ACCESS;
  const { error } = await s.supabase.rpc(ACCESS[kind].rpc, { p_org: c.org, p_user: c.user, p_on: c.on, p_reason: c.reason.trim() });
  revalidatePath("/team/access");
  if (error) back(`err=${encodeURIComponent(isMissingDb(error) ? "Access controls aren't available until the database update is applied." : errMsg(error))}`);
  back(`msg=${encodeURIComponent(c.on ? `${ACCESS[kind].label} granted.` : `${ACCESS[kind].label} removed.`)}`);
}
