import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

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
