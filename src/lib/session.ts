import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { WS_COOKIE, defaultWorkspace, parseWorkspace, viewMemberships, type Workspace } from "@/lib/workspace";

/** Workspaces feature (ships off). The database wrapper feature_on() (migration not applied yet) must exist and say on;
 *  any error means off, which keeps today's behavior. Asked for every account with a company (or a failed membership load). */
async function workspacesOn(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.rpc("feature_on", { p_key: "workspaces" });
  return !error && data === true;
}

export type Membership = { org_id: string; role: string; orgs: { id: string; name: string; kind: "planner" | "production" | "labor" } };

export async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: profile }, { data: memberships, error: membershipsError }, { data: roster }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").eq("id", user.id).maybeSingle(),
    supabase.from("memberships").select("org_id, role, orgs(id, name, kind)").eq("user_id", user.id),
    supabase.from("labor_roster").select("labor_org, staff, orgs(id, name)").eq("user_id", user.id),
  ]);
  const all = ((memberships ?? []) as unknown as Membership[]);
  const onRoster = (roster ?? []).length > 0;
  // A personal (freelance) workspace exists only for real freelance roster entries, not in-house staff rows.
  const freelance = (roster ?? []).some((r) => !(r as { staff?: boolean }).staff);
  // Workspace. With the feature on, every account with a company has an active workspace whether or not a cookie is sent.
  // The cookie is only an untrusted preference: it is used when it names this user and a live membership, else the default.
  // A failed membership load makes the workspace personal-with-no-company, so every company write fails closed.
  const raw = (await cookies()).get(WS_COOKIE)?.value;
  const active = (all.length > 0 || !!membershipsError) && (await workspacesOn(supabase));
  const chosen = active && !membershipsError ? parseWorkspace(raw, user.id, all, freelance) : null;
  const workspace: Workspace = membershipsError ? { kind: "personal" } : chosen ?? defaultWorkspace(all);
  const mems = active ? viewMemberships(all, workspace) : all;
  return {
    supabase,
    user,
    profile,
    memberships: mems,
    /** Every membership, regardless of the workspace view (for validation and the switcher). */
    allMemberships: all,
    workspace,
    /** A valid cookie choice was applied (feature on). */
    workspaceChosen: !!chosen,
    /** Feature on for this account: pages are scoped to the workspace and every write is bound to it. Off = today's behavior. */
    workspaceActive: active,
    /** Has a personal (freelance) context besides a company, so personal writes must come from the personal workspace. */
    hasPersonal: freelance && all.length > 0,
    // True when the membership lookup failed, so callers can avoid treating the account as having no company.
    membershipsError: !!membershipsError,
    freelancerOf: (roster ?? []) as unknown as { labor_org: string; orgs: { id: string; name: string } }[],
    isFreelancer: (roster ?? []).length > 0,
  };
}

export function errMsg(e: unknown) {
  const m = (e as { message?: string })?.message ?? String(e);
  return m.replace(/^.*?ERROR:\s*/, "");
}
