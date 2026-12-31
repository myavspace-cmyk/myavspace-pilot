import { createClient } from "@/lib/supabase/server";
import { BUILT_IN, LOGO_FILE } from "@/lib/platform-logo-assets";

// Stable logo addresses (/brand-logo/header.png, watermark.png, watermark-dark.png, favicon.png) for every place that
// shows the MyAVSpace logo: each redirects to the newest Super Admin upload (Admin > Customization), or to the built-in
// image while that slot has no upload. Public: the landing page, sign-in pages, public profiles and emails use them.
export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const kind = LOGO_FILE[file];
  if (!kind) return new Response(null, { status: 404 });
  let target = BUILT_IN[kind];
  try {
    const sb = await createClient();
    const { data, error } = await sb.rpc("platform_public_logos");
    const v = !error && data && typeof data === "object" ? Number((data as Record<string, unknown>)[kind]) : 0;
    if (Number.isSafeInteger(v) && v > 0) target = `/api/platform-logo?kind=${kind}&v=${v}`;
  } catch { /* built-in image */ }
  // Short cache, now also at Vercel's edge (s-maxage), so most requests never reach this function: a new upload still
  // shows up within a few minutes everywhere. The answer is the same for everyone (public logos only).
  return new Response(null, { status: 307, headers: { Location: new URL(target, req.url).toString(), "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" } });
}
