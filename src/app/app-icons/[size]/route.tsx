import { ImageResponse } from "next/og";
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params;
  if (raw !== "192" && raw !== "512") return new Response(null, { status: 404 });
  const size = Number(raw);
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
      <svg width={size * 0.78} height={size * 0.78} viewBox="276 -36 384 384">
        <g fill="#8208c9">
          <path d="M296 207 386 0 476 207 425 207 386 104 347 207Z" />
          <circle cx="386" cy="194" r="13" />
          <path d="M459 99 505 99 550 209 590 99 639 99 550 309Z" />
        </g>
      </svg>
    </div>, { width: size, height: size },
  );
}
