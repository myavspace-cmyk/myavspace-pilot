import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { APPEARANCE_BACKGROUNDS, appearanceFromCookie } from "@/lib/appearance";
export const dynamic = "force-dynamic";
export async function GET() {
  const appearance = appearanceFromCookie((await cookies()).get("theme")?.value);
  let info = { name: "MyAVSpace", short_name: "MyAVSpace", theme_color: "#8208c9" };
  let iconVersion = 0;
  try {
    const sb = await createClient();
    const [{ data }, icon] = await Promise.all([sb.rpc("app_install_metadata"), sb.rpc("platform_app_icon_version")]);
    if (!icon.error && Number.isSafeInteger(icon.data) && Number(icon.data) > 0) iconVersion = Number(icon.data);
    if (data && typeof data === "object") {
      const v = data as typeof info;
      if (typeof v.name === "string" && v.name.length <= 60 &&
          typeof v.short_name === "string" && v.short_name.length <= 20 &&
          /^#[0-9a-f]{6}$/i.test(v.theme_color)) info = v;
    }
  } catch { /* Use the bundled install settings before the migration is available. */ }
  return Response.json({
    ...info, start_url: "/", scope: "/", display: "standalone",
    background_color: APPEARANCE_BACKGROUNDS[appearance === "dark" ? "dark" : "light"],
    icons: [192, 512].map(size => ({ src: `/app-icons/${size}${iconVersion ? `?v=${iconVersion}` : ""}`, sizes: `${size}x${size}`, type: "image/png", purpose: "any" })),
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } });
}
