// A company's logo (company_branding). Served by this app, never by a signed Storage URL: every request asks the
// database (get_org_logo), which answers only while branding is on in the database and only to a current member of
// that company. Browsers must revalidate every time (no-cache + ETag), so after a switch-off or a departure the next
// page shows no logo. The bytes are validated again before they are served, with headers that stop them being
// treated as anything but an image. The path is under /api/ on purpose: src/proxy.ts covers it (signed-in session and
// blocked or suspended accounts are turned away first), unlike /brand/, which the proxy skips for public landing files.
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { UUID_RE } from "@/lib/brand";
import { byteaToBytes, validateLogo } from "@/lib/logo-check";

export const dynamic = "force-dynamic";

const BASE = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
};
const none = () => new Response(null, { status: 404, headers: { ...BASE, "Cache-Control": "no-store" } });

type Row = { logo: string | null; logo_type: string; logo_version: number };

export async function GET(req: Request, ctx: { params: Promise<{ org: string }> }) {
  if (!featureOn("company_branding")) return none();
  const { org } = await ctx.params;
  if (!UUID_RE.test(org)) return none();
  const known = /^"v([1-9][0-9]{0,14})"$/.exec(req.headers.get("if-none-match") ?? "")?.[1];
  const sb = await createClient();
  const { data, error } = await sb.rpc("get_org_logo", { p_org: org, p_known_version: known ? Number(known) : null });
  const row = !error && Array.isArray(data) && data.length === 1 ? (data[0] as Row) : null;
  if (!row || !Number.isSafeInteger(row.logo_version) || row.logo_version < 1) return none();
  const headers = { ...BASE, "Cache-Control": "private, no-cache", ETag: `"v${row.logo_version}"`, Vary: "Cookie" };
  if (row.logo === null) {
    // The database left the bytes out only because the caller already has this exact version, and only after the same
    // switch and membership checks.
    return known && Number(known) === row.logo_version ? new Response(null, { status: 304, headers }) : none();
  }
  const bytes = byteaToBytes(row.logo);
  const chk = bytes ? validateLogo(bytes) : null;
  if (!bytes || !chk?.ok || chk.type !== row.logo_type) return none();
  return new Response(bytes as unknown as BodyInit, { status: 200, headers: { ...headers, "Content-Type": chk.type, "Content-Length": String(bytes.length) } });
}
