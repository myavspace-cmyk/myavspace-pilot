import { createClient } from "@/lib/supabase/server";
import { byteaToBytes, encodePng, validPixels } from "@/lib/logo-check";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store", "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export async function GET(req: Request) {
  const version = new URL(req.url).searchParams.get("v") ?? "";
  if (!/^[1-9][0-9]{0,14}$/.test(version)) return new Response(null, { status: 404, headers });
  const sb = await createClient();
  const { data, error } = await sb.rpc("get_platform_ui_logo", { p_version: Number(version) });
  const row = !error && Array.isArray(data) && data.length === 1
    ? data[0] as { width: number; height: number; rgba: string } : null;
  if (!row) return new Response(null, { status: 404, headers });
  const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
  if (!validPixels(pixels)) return new Response(null, { status: 404, headers });
  return new Response(encodePng(pixels) as unknown as BodyInit, { headers: { ...headers, "Content-Type": "image/png" } });
}
