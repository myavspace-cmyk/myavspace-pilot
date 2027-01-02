import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@/lib/supabase/server";
import { byteaToBytes, encodePng, validPixels } from "@/lib/logo-check";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Use the public white logo upload when available. A bundled white mark covers an unavailable database.
async function whiteLogo() {
  try {
    const sb = await createClient();
    const { data: versions } = await sb.rpc("platform_public_logos");
    const version = Number((versions as { watermark_dark?: number } | null)?.watermark_dark);
    if (Number.isSafeInteger(version) && version > 0) {
      const { data, error } = await sb.rpc("get_platform_public_logo", { p_kind: "watermark_dark", p_version: version });
      const row = !error && Array.isArray(data) && data.length === 1
        ? data[0] as { width: number; height: number; rgba: string } : null;
      if (row) {
        const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
        if (validPixels(pixels)) return Buffer.from(encodePng(pixels));
      }
    }
  } catch { /* Use the bundled mark. */ }
  return readFile(join(process.cwd(), "public/brand/logo-watermark-white.png"));
}
export async function GET() {
  const logo = await whiteLogo();
  const src = "data:image/png;base64," + logo.toString("base64");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#171320" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="MyAVSpace" style={{ width: 650, height: 420, objectFit: "contain" }} />
    </div>, { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } }
  );
}
