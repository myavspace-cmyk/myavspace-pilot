// A company's logo for its own sign-in link (/login/<link>). Public on purpose, but only while the company's admin has
// the link turned on, the company is on a paid plan and branding is on: company_signin_logo checks all of that on every
// request. Built from decoded pixels into a clean PNG and self-checked, like /api/company-logo.
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { validSlug } from "@/lib/company-signin";
import { byteaToBytes, decodePng, encodePng, validPixels } from "@/lib/logo-check";

export const dynamic = "force-dynamic";
const BASE = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin" };
const none = () => new Response(null, { status: 404, headers: { ...BASE, "Cache-Control": "no-store" } });

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!featureOn("company_admin")) return none();
  const { slug } = await ctx.params;
  const v = Number(new URL(req.url).searchParams.get("v"));
  if (!validSlug(slug) || !Number.isSafeInteger(v) || v < 1) return none();
  const sb = await createClient();
  const { data, error } = await sb.rpc("company_signin_logo", { p_slug: slug, p_version: v });
  const row = !error && Array.isArray(data) && data.length === 1 ? (data[0] as { logo_rgba: string; logo_width: number; logo_height: number }) : null;
  if (!row) return none();
  const px = { width: row.logo_width, height: row.logo_height, rgba: byteaToBytes(row.logo_rgba) };
  if (!validPixels(px)) return none();
  const png = encodePng(px);
  if (!decodePng(png).ok) return none();
  // Short cache: turning the link off takes effect within a few minutes.
  return new Response(png as unknown as BodyInit, { headers: { ...BASE, "Content-Type": "image/png", "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600", "Content-Length": String(png.length) } });
}
