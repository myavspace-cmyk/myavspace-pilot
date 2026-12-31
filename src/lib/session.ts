import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { userShellData } from "@/lib/shell-data";

export type Membership = { org_id: string; role: string; orgs: { id: string; name: string; kind: "planner" | "production" | "labor" } };

// One verified sign-in lookup per request, shared by the page and the app shell (React cache is per request, so nothing
// is shared between people or requests). getUser() still asks the auth server every request, so revoked sessions,
// email-change protection and E02 behave exactly as before; it just isn't asked twice.
export const sessionUser = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
});

// shell: false for server actions and other callers that never render the app shell.
export async function requireUser({ shell = true }: { shell?: boolean } = {}) {
  const { supabase, user } = await sessionUser();
  if (!user) redirect("/login");
  // Start the app shell's per-user reads now, alongside this page's own data (the shell used to start them only after
  // the page finished). Same queries, same permission checks; the shell awaits this same promise.
  if (shell) userShellData(supabase, user.id).catch(() => undefined);
  const [{ data: profile }, { data: memberships, error: membershipsError }, { data: roster }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").eq("id", user.id).maybeSingle(),
    supabase.from("memberships").select("org_id, role, orgs(id, name, kind)").eq("user_id", user.id),
    supabase.from("labor_roster").select("labor_org, orgs(id, name)").eq("user_id", user.id),
  ]);
  const mems = ((memberships ?? []) as unknown as Membership[]);
  return {
    supabase,
    user,
    profile,
    memberships: mems,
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
