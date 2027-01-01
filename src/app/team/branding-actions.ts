"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { normalizeHex, cleanSlogan, UUID_RE } from "@/lib/brand";
import { LOGO_FILE_MAX, logoFromUpload, bytesToBytea } from "@/lib/logo-check";


// Company admins set their company's color, slogan and logo (company_branding switch). Logos: PNG only (V1). The file
// is fully decoded here (bounded) and scaled to fit 256 x 256; only the decoded pixels and their size are sent. One
// database call saves everything: set_org_branding checks admin rights and the exact pixel size, locks the company's
// branding and refuses a save made from an out-of-date page ("version"). No file is uploaded or stored anywhere.
export async function saveBranding(f: FormData) {
  // Return to the Team page, or to the Company Admin panel when the form came from there.
  const dest = f.get("back") === "company-admin" ? "/company-admin" : "/team";
  const back = (q: string): never => redirect(`${dest}?${q}#branding`);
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
  let logo: { p_logo_rgba: string; p_logo_width: number; p_logo_height: number } | null = null;
  const file = f.get("logo");
  if (file instanceof File && file.size > 0) {
    if (clear) back(`err=${encodeURIComponent("Upload a new logo or remove the current one, not both.")}`);
    if (file.size > LOGO_FILE_MAX) back(`err=${encodeURIComponent("The logo must be 512 KB or smaller.")}`);
    const px = logoFromUpload(new Uint8Array(await file.arrayBuffer()));
    if (!px.ok) back(`err=${encodeURIComponent(px.error)}`);
    else logo = { p_logo_rgba: bytesToBytea(px.rgba), p_logo_width: px.width, p_logo_height: px.height };
  }
  const clearDark = f.get("clear_dark_logo") === "1";
  let dark: { rgba: string; width: number; height: number } | null = null;
  const darkFile = f.get("dark_logo");
  if (darkFile instanceof File && darkFile.size > 0) {
    if (clearDark) back(`err=${encodeURIComponent("Upload a dark logo or remove it, not both.")}`);
    if (darkFile.size > LOGO_FILE_MAX) back(`err=${encodeURIComponent("The dark logo must be 512 KB or smaller.")}`);
    const px = logoFromUpload(new Uint8Array(await darkFile.arrayBuffer()));
    if (!px.ok) back(`err=${encodeURIComponent(px.error)}`);
    else dark = { rgba: bytesToBytea(px.rgba), width: px.width, height: px.height };
  }
  const sb = await createClient();
  const base = {
    p_org: org, p_expected_version: version, p_color: color, p_slogan: slogan,
    p_logo_rgba: logo?.p_logo_rgba ?? null, p_logo_width: logo?.p_logo_width ?? null, p_logo_height: logo?.p_logo_height ?? null,
    p_clear_logo: clear,
  };
  const themes = f.get("logo_themes") === "1";
  const { error } = await sb.rpc(themes ? "set_org_branding_themes" : "set_org_branding", {
    ...base, ...(themes ? { p_dark_rgba: dark?.rgba ?? null, p_dark_width: dark?.width ?? null,
      p_dark_height: dark?.height ?? null, p_clear_dark: clearDark } : {}),
  });
  revalidatePath("/", "layout");
  if (error) back(`err=${encodeURIComponent(errMsg(error))}`);
  back(`msg=${encodeURIComponent("Branding saved. Everyone in your company sees it on their next page.")}`);
}
