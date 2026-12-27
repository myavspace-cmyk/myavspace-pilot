"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { errMsg } from "@/lib/session";
import { parseUi } from "@/lib/ui-customization";
import { bytesToBytea, logoFromUpload, LOGO_FILE_MAX } from "@/lib/logo-check";
import { isPlatformLogoKind } from "@/lib/platform-logo-assets";
import { checkHeaderLogoUpload } from "@/lib/header-logo";

const HERE = "/admin/customization";
const fail = (message: string): never => redirect(HERE + "?" + new URLSearchParams({ err: message }));
export async function saveCustomization(f: FormData) {
  const version = String(f.get("version") ?? "");
  if (!/^(0|[1-9][0-9]{0,14})$/.test(version)) fail("Reload the page and try again.");
  let raw: unknown;
  try { raw = JSON.parse(String(f.get("settings") ?? "")); } catch { fail("Invalid settings."); }
  const settings = parseUi(raw);
  if (JSON.stringify(settings) !== JSON.stringify(raw)) fail("Check the settings and menu links.");
  const clear = f.get("clearLogo") === "1";
  let pixels: { width: number; height: number; rgba: string } | null = null;
  const file = f.get("logo");
  if (file instanceof File && file.size > 0) {
    if (clear) fail("Upload or remove the logo, not both.");
    if (file.size > LOGO_FILE_MAX) fail("The logo must be 512 KB or smaller.");
    const p = logoFromUpload(new Uint8Array(await file.arrayBuffer()));
    if (!p.ok) fail(p.error);
    else pixels = { width: p.width, height: p.height, rgba: bytesToBytea(p.rgba) };
  }
  const sb = await createClient();
  const { error } = await sb.rpc("admin_save_ui_customization", {
    p_expected_version: Number(version), p_settings: settings,
    p_width: pixels?.width ?? null, p_height: pixels?.height ?? null,
    p_rgba: pixels?.rgba ?? null, p_clear: clear,
  });
  if (error) { adminRedirectFor(error, HERE); fail(errMsg(error)); }
  revalidatePath("/", "layout");
  redirect(HERE + "?msg=" + encodeURIComponent("Customization saved."));
}

export async function savePlatformLogo(f: FormData) {
  const kind = f.get("kind"), version = String(f.get("version") ?? ""), operation = f.get("operation");
  if (!isPlatformLogoKind(kind) || !/^(0|[1-9][0-9]{0,14})$/.test(version) ||
      (operation !== "upload" && operation !== "clear")) fail("Invalid logo settings.");
  const file = f.get("logo");
  const hasFile = file instanceof File && file.size > 0;
  if ((operation === "upload" && !hasFile) || (operation === "clear" && hasFile)) fail("Choose an image or restore the default.");
  let pixels: { width: number; height: number; rgba: string } | null = null;
  if (hasFile) {
    if (file.size > LOGO_FILE_MAX) fail("The logo must be 512 KB or smaller.");
    const p = logoFromUpload(new Uint8Array(await file.arrayBuffer()));
    if (!p.ok) fail(p.error);
    else if (kind === "header") {
      // Header: transparent background (a solid one is removed), light enough for the purple header, and fitted to
      // the 275 x 150 standard frame (src/lib/header-logo.ts).
      const h = checkHeaderLogoUpload(p);
      if (!h.ok) fail(h.error);
      else pixels = { width: h.pixels.width, height: h.pixels.height, rgba: bytesToBytea(h.pixels.rgba) };
    } else pixels = { width: p.width, height: p.height, rgba: bytesToBytea(p.rgba) };
  }
  const sb = await createClient();
  const { error } = await sb.rpc("admin_save_platform_logo", {
    p_kind: kind, p_expected_version: Number(version), p_width: pixels?.width ?? null,
    p_height: pixels?.height ?? null, p_rgba: pixels?.rgba ?? null, p_clear: operation === "clear",
  });
  if (error) { adminRedirectFor(error, HERE); fail(errMsg(error)); }
  revalidatePath("/", "layout");
  redirect(HERE + "?msg=" + encodeURIComponent("Logo saved."));
}
