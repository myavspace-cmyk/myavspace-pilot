import { createClient } from "@/lib/supabase/server";
import { byteaToBytes, encodePng, validPixels } from "@/lib/logo-check";
import { normalizeHeaderLogo } from "@/lib/header-logo";
import { isPublicLogoKind } from "@/lib/platform-logo-assets";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store", "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};
// Public brand logos (header, faded logos, favicon): the same for everyone, so they can be cached and embedded (emails).
// Public logos are addressed by version (?v=), so they never change in place: cache them at the edge too (s-maxage).
// Menu and admin logos keep "private, no-store".
const publicHeaders = { ...headers, "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable", "Vary": "Accept-Encoding", "Cross-Origin-Resource-Policy": "cross-origin" };
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const version = params.get("v") ?? "", kind = params.get("kind");
  if (!/^[1-9][0-9]{0,14}$/.test(version)) return new Response(null, { status: 404, headers });
  if (kind !== null && kind !== "sidebar" && kind !== "sidebar_dark" && !isPublicLogoKind(kind)) return new Response(null, { status: 404, headers });
  const sb = await createClient();
  const pub = isPublicLogoKind(kind);
  let { data, error } = pub
    ? await sb.rpc("get_platform_public_logo", { p_kind: kind, p_version: Number(version) })
    : kind ? await sb.rpc("get_platform_nav_logo", { p_kind: kind, p_version: Number(version) })
    : await sb.rpc("get_platform_ui_logo", { p_version: Number(version) });
  // Before 20261230040000 is applied the public lookup doesn't exist yet: header logos fall back to the menu lookup.
  if (error && kind === "header") ({ data, error } = await sb.rpc("get_platform_nav_logo", { p_kind: kind, p_version: Number(version) }));
  const row = !error && Array.isArray(data) && data.length === 1
    ? data[0] as { width: number; height: number; rgba: string } : null;
  if (!row) return new Response(null, { status: 404, headers });
  const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
  if (!validPixels(pixels)) return new Response(null, { status: 404, headers });
  // Header logos are always served transparent on the standard frame, including ones saved before uploads were
  // normalized (a solid background behind the logo is removed here, so no box shows on the purple header).
  const out = kind === "header" ? normalizeHeaderLogo(pixels) : pixels;
  return new Response(encodePng(out) as unknown as BodyInit, { headers: { ...(pub && !error ? publicHeaders : headers), "Content-Type": "image/png" } });
}
