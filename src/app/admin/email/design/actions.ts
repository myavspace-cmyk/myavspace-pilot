"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { normalizeEmailDesign, emailDesignIssues, emailImageUrl, type EmailDesign } from "../../../../../supabase/functions/_shared/email-design";

export async function saveEmailDesign(f: FormData) {
  const scope = String(f.get("scope") ?? "");
  const version = Number(f.get("version"));
  const reset = f.get("reset") === "1";
  const fail = (message: string): never => redirect("/admin/email/design?" + new URLSearchParams({ err: message, scope }));
  if (!/^[a-z0-9_]{1,80}$/.test(scope) || !Number.isSafeInteger(version) || version < 0) fail("Invalid design request.");
  let design: EmailDesign | null = null;
  if (!reset) {
    let raw: Record<string, unknown>;
    try { raw = JSON.parse(String(f.get("design") ?? "")); } catch { return fail("Invalid design."); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Invalid design.");
    if ((raw.logoUrl && !emailImageUrl(raw.logoUrl)) || (raw.bannerUrl && !emailImageUrl(raw.bannerUrl))) return fail("Use public HTTPS image URLs.");
    design = normalizeEmailDesign(raw);
    const issues = emailDesignIssues(design);
    if (issues.length) return fail(issues.join(" "));
  }
  const sb = await createClient();
  const { error } = await sb.rpc("admin_email_design_save", { p_scope: scope, p_version: version, p_design: design });
  if (error) adminRedirectFor(error, "/admin/email/design");
  revalidatePath("/admin/email/design"); revalidatePath("/admin/email");
  redirect("/admin/email/design?" + new URLSearchParams({ scope, msg: reset ? "Design reset." : "Email design saved." }));
}
