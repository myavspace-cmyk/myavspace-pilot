"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { errMsg } from "@/lib/session";
import { UUID_RE } from "@/lib/brand";

// Company Admin, phase 1: the company's own sign-in link. company_signin_save checks that the caller is an admin of
// a company on a paid plan, validates and reserves the name, and records the change in the company's admin log.
export async function saveSigninLink(f: FormData) {
  if (!featureOn("company_admin")) redirect("/");
  const org = String(f.get("org") ?? "");
  const back = (q: Record<string, string>): never => redirect(`/company-admin?${new URLSearchParams(q)}#signin`);
  if (!UUID_RE.test(org)) back({ err: "Reload the page and try again." });
  const slug = String(f.get("slug") ?? "").trim().toLowerCase();
  const enabled = f.get("enabled") === "1";
  const sb = await createClient();
  const { error } = await sb.rpc("company_signin_save", { p_org: org, p_slug: slug, p_enabled: enabled });
  revalidatePath("/company-admin");
  if (error) back({ err: errMsg(error) });
  back({ msg: enabled ? "Sign-in link is on. Share it with your team." : "Sign-in link saved and turned off." });
}
