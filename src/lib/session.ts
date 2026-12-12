import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { WS_COOKIE, defaultWorkspace, parseWorkspace, viewMemberships, type Workspace } from "@/lib/workspace";

/** Workspaces feature (ships off). Fail-closed: the database wrapper feature_on() (migration not applied yet) must exist
 *  and say on; any error means off. Only asked when a workspace cookie is present, so pages without one cost nothing. */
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
    supabase.from("labor_roster").select("labor_org, orgs(id, name)").eq("user_id", user.id),
  ]);
  const all = ((memberships ?? []) as unknown as Membership[]);
  const onRoster = (roster ?? []).length > 0;
  // Workspace: only when a cookie is present, the feature is on and the cookie is valid for this user and request.
  const raw = (await cookies()).get(WS_COOKIE)?.value;
  const chosen = raw && !membershipsError && (await workspacesOn(supabase)) ? parseWorkspace(raw, user.id, all, onRoster) : null;
  const workspace: Workspace = chosen ?? defaultWorkspace(all);
  const mems = chosen ? viewMemberships(all, chosen) : all;
  return {
    supabase,
    user,
    profile,
    memberships: mems,
    /** Every membership, regardless of the workspace view (for validation and the switcher). */
    allMemberships: all,
    workspace,
    /** True only when a valid workspace was chosen with the feature on; otherwise behavior is exactly as before. */
    workspaceChosen: !!chosen,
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
