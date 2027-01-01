import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-static";
export async function GET() {
  const logo = await readFile(join(process.cwd(), "public/brand/logo-watermark-white.png"));
  const src = "data:image/png;base64," + logo.toString("base64");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#171320" }}>
      {/* The solid background keeps the white mark legible in dark and light messaging apps. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="MyAVSpace" style={{ width: 650, height: 420, objectFit: "contain" }} />
    </div>, { width: 1200, height: 630 }
  );
}
