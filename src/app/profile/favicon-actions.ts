"use server";
import { createClient } from "@/lib/supabase/server";
import { LOGO_FILE_MAX, logoFromUpload, bytesToBytea } from "@/lib/logo-check";

export async function savePersonalFavicon(form: FormData): Promise<{ ok: boolean; message: string }> {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { ok: false, message: "Sign in again to save your logo." };
  const clear = form.get("clear") === "1";
  const file = form.get("logo");
  let pixels: { width: number; height: number; rgba: string } | null = null;
  if (file instanceof File && file.size > 0) {
    if (clear) return { ok: false, message: "Choose upload or removal." };
    if (file.size > LOGO_FILE_MAX) return { ok: false, message: "Use a PNG of 512 KB or smaller." };
    const decoded = logoFromUpload(new Uint8Array(await file.arrayBuffer()));
    if (!decoded.ok) return { ok: false, message: decoded.error };
    pixels = { width: decoded.width, height: decoded.height, rgba: bytesToBytea(decoded.rgba) };
  } else if (!clear) {
    return { ok: false, message: "Choose a PNG to upload." };
  }
  const { error } = await sb.rpc("set_my_favicon", {
    p_width: pixels?.width ?? null, p_height: pixels?.height ?? null, p_rgba: pixels?.rgba ?? null,
  });
  if (error) return { ok: false, message: "Your logo could not be saved. Please try again." };
  return { ok: true, message: clear ? "Personal logo removed." : "Personal logo saved." };
}
