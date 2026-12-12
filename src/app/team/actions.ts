"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardCompanyContext, guardWorkspaceOrg } from "@/lib/workspace-guard";

export async function invite(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  if (f.get("type") === "freelancer" && f.get("admin")) {
    redirect(`/team?err=${encodeURIComponent("Freelancers can't be admins. To make someone an admin, invite them as a Staff member. They can still be added to your crew list.")}`);
  }
  const sb = await createClient();
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const { error } = await sb.rpc("create_invite", {
    p_email: email, p_full_name: String(f.get("name") ?? ""), p_org: String(f.get("org")),
    p_as_freelancer: f.get("type") === "freelancer", p_role: f.get("admin") ? "admin" : "member",
  });
  revalidatePath("/team");
  redirect(`/team?${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(`${email} is invited. Send them the pilot link; they sign in with that email.`)}`}`);
}

export async function setDepartment(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const { error } = await sb.rpc("set_member_department", { p_org: String(f.get("org")), p_user: String(f.get("user")), p_department: String(f.get("department") ?? "") });
  revalidatePath("/team");
  redirect(`/team?${error ? `err=${encodeURIComponent(errMsg(error))}` : "msg=Department saved."}`);
}

export async function setInHouse(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const on = f.get("on") === "1";
  const args = { p_org: String(f.get("org")), p_user: String(f.get("user")) };
  const { error } = await sb.rpc(on ? "add_team_member" : "remove_team_member", args);
  revalidatePath("/team");
  redirect(`/team?${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${on ? "Added to the in-house crew." : "Removed from the in-house crew."}`}`);
}
