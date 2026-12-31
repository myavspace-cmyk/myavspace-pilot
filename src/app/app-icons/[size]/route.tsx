import { ImageResponse } from "next/og";
import { createClient } from "@/lib/supabase/server";
import { byteaToBytes, encodePng, validPixels } from "@/lib/logo-check";
export const dynamic = "force-dynamic";
// The install manifest links these as /app-icons/192?v=<version>: a versioned icon never changes in place, so it is cached
// for a year (browser and Vercel's edge). Without a version, five minutes. The icon is the same for everyone. Before,
// every request redrew it from the database (no-store).
const cacheFor = (req: Request) => /^[1-9][0-9]{0,14}$/.test(new URL(req.url).searchParams.get("v") ?? "")
  ? "public, max-age=31536000, s-maxage=31536000, immutable" : "public, max-age=300, s-maxage=300";
export async function GET(req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params;
  if (raw !== "192" && raw !== "512") return new Response(null, { status: 404 });
  const size = Number(raw);
  try {
    const sb = await createClient();
    const { data, error } = await sb.rpc("get_platform_app_icon");
    const row = !error && Array.isArray(data) && data.length === 1 ? data[0] as { width: number; height: number; rgba: string } : null;
    if (row) {
      const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
      if (validPixels(pixels)) {
        const src = "data:image/png;base64," + Buffer.from(encodePng(pixels)).toString("base64");
        return new ImageResponse(
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- decoded platform icon */}
            <img src={src} width={size} height={size} style={{ objectFit: "contain" }} />
          </div>, { width: size, height: size, headers: { "Cache-Control": cacheFor(req) } },
        );
      }
    }
  } catch { /* Use the bundled icon until the database update is available. */ }
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
      <svg width={size * 0.78} height={size * 0.78} viewBox="276 -36 384 384">
        <g fill="#8208c9">
          <path d="M296 207 386 0 476 207 425 207 386 104 347 207Z" />
          <circle cx="386" cy="194" r="13" />
          <path d="M459 99 505 99 550 209 590 99 639 99 550 309Z" />
        </g>
      </svg>
    </div>, { width: size, height: size, headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } },
  );
}
