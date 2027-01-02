import { createClient } from "@/lib/supabase/server";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new Response(null, { status: 404 });
  const sb = await createClient();
  const { data, error } = await sb.rpc("email_studio_asset", { p_id: id });
  const asset = data as { mime?: string; base64?: string } | null;
  if (error || !asset?.base64 || !["image/png","image/jpeg","image/webp"].includes(asset.mime ?? "")) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(Buffer.from(asset.base64, "base64")), { headers: {
    "Content-Type": asset.mime!, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "public, max-age=31536000, immutable",
  } });
}
