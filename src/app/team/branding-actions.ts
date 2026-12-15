"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { checkLogo, normalizeHex, cleanSlogan } from "@/lib/brand";

const back = (q: string) => redirect(`/team?${q}#branding`);

// Company admins set their company's color, slogan and logo (company_branding switch). The database function checks
// admin rights, values and that the logo is in this company's private folder; this action checks the file first.
export async function saveBranding(f: FormData) {
  if (!featureOn("company_branding")) redirect("/team");
  const sb = await createClient();
  const org = String(f.get("org") ?? "");
  const colorIn = String(f.get("color") ?? "").trim();
  const color = colorIn ? normalizeHex(colorIn) : null;
  if (colorIn && !color) back(`err=${encodeURIComponent("Pick a color like #1f6feb.")}`);
  const slogan = cleanSlogan(String(f.get("slogan") ?? ""));
  let path: string | null = null;
  const file = f.get("logo");
  if (file instanceof File && file.size > 0) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const chk = checkLogo(bytes, file.size);
    if ("error" in chk) back(`err=${encodeURIComponent(chk.error)}`);
    const ok = chk as { ext: string; type: string };
    path = `${org}/logo-${Date.now()}.${ok.ext}`;
    const up = await sb.storage.from("org-logos").upload(path, bytes, { contentType: ok.type, upsert: false });
    if (up.error) back(`err=${encodeURIComponent("The logo couldn't be uploaded. Only company admins can change branding.")}`);
  }
  const { error } = await sb.rpc("set_org_branding", { p_org: org, p_color: color, p_slogan: slogan, p_logo_path: path, p_clear_logo: f.get("clear_logo") === "1" });
  revalidatePath("/", "layout");
  if (error) back(`err=${encodeURIComponent(errMsg(error))}`);
  back(`msg=${encodeURIComponent("Branding saved. Everyone in your company sees it on their next page.")}`);
}
