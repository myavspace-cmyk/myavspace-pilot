"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { normalizeHex, cleanSlogan, UUID_RE } from "@/lib/brand";
import { LOGO_MAX, validateLogo, bytesToBytea } from "@/lib/logo-check";

const back = (q: string) => redirect(`/team?${q}#branding`);

// Company admins set their company's color, slogan and logo (company_branding switch). One database call saves
// everything: set_org_branding checks admin rights, validates the logo bytes itself, locks the company's branding and
// refuses a save made from an out-of-date page ("version"). The file is fully checked here first for a clear message.
// There is no separate file upload, so a refused or concurrent save never leaves a file behind.
export async function saveBranding(f: FormData) {
  if (!featureOn("company_branding")) redirect("/team");
  const org = String(f.get("org") ?? "");
  if (!UUID_RE.test(org)) back(`err=${encodeURIComponent("Reload the page and try again.")}`);
  const versionIn = String(f.get("version") ?? "");
  const version = /^(0|[1-9][0-9]{0,14})$/.test(versionIn) ? Number(versionIn) : -1;   // the version the page was loaded at
  if (version < 0) back(`err=${encodeURIComponent("Reload the page and try again.")}`);
  const colorIn = String(f.get("color") ?? "").trim();
  const color = colorIn ? normalizeHex(colorIn) : null;
  if (colorIn && !color) back(`err=${encodeURIComponent("Pick a color like #1f6feb.")}`);
  const slogan = cleanSlogan(String(f.get("slogan") ?? ""));
  const clear = f.get("clear_logo") === "1";
  let logo: string | null = null;
  const file = f.get("logo");
  if (file instanceof File && file.size > 0) {
    if (clear) back(`err=${encodeURIComponent("Upload a new logo or remove the current one, not both.")}`);
    if (file.size > LOGO_MAX) back(`err=${encodeURIComponent("The logo must be 512 KB or smaller.")}`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const chk = validateLogo(bytes);
    if (!chk.ok) back(`err=${encodeURIComponent(chk.error)}`);
    logo = bytesToBytea(bytes);
  }
  const sb = await createClient();
  const { error } = await sb.rpc("set_org_branding", {
    p_org: org, p_expected_version: version, p_color: color, p_slogan: slogan, p_logo: logo, p_clear_logo: clear,
  });
  revalidatePath("/", "layout");
  if (error) back(`err=${encodeURIComponent(errMsg(error))}`);
  back(`msg=${encodeURIComponent("Branding saved. Everyone in your company sees it on their next page.")}`);
}
