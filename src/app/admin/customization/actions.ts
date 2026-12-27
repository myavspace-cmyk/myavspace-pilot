"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { errMsg } from "@/lib/session";
import { parseUi } from "@/lib/ui-customization";
import { bytesToBytea, logoFromUpload, LOGO_FILE_MAX } from "@/lib/logo-check";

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
