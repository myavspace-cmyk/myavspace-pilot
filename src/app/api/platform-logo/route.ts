import { createClient } from "@/lib/supabase/server";
import { byteaToBytes, encodePng, validPixels } from "@/lib/logo-check";
import { normalizeHeaderLogo } from "@/lib/header-logo";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store", "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const version = params.get("v") ?? "", kind = params.get("kind");
  if (!/^[1-9][0-9]{0,14}$/.test(version)) return new Response(null, { status: 404, headers });
  if (kind !== null && kind !== "header" && kind !== "sidebar" && kind !== "sidebar_dark") return new Response(null, { status: 404, headers });
  const sb = await createClient();
  const { data, error } = kind
    ? await sb.rpc("get_platform_nav_logo", { p_kind: kind, p_version: Number(version) })
    : await sb.rpc("get_platform_ui_logo", { p_version: Number(version) });
  const row = !error && Array.isArray(data) && data.length === 1
    ? data[0] as { width: number; height: number; rgba: string } : null;
  if (!row) return new Response(null, { status: 404, headers });
  const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
  if (!validPixels(pixels)) return new Response(null, { status: 404, headers });
  // Header logos are always served transparent on the standard frame, including ones saved before uploads were
  // normalized (a solid background behind the logo is removed here, so no box shows on the purple header).
  const out = kind === "header" ? normalizeHeaderLogo(pixels) : pixels;
  return new Response(encodePng(out) as unknown as BodyInit, { headers: { ...headers, "Content-Type": "image/png" } });
}
