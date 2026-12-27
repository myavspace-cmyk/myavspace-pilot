import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { faviconChoice, initialsIcon } from "@/lib/account-favicon";
import { logoPath } from "@/lib/brand";
import { byteaToBytes, decodePng, encodePng, validPixels } from "@/lib/logo-check";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const fallback = (name: string) => new Response(initialsIcon(name), {
  headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8" },
});
const platform = (req: Request) => new Response(null, {
  status: 307, headers: { ...headers, Location: new URL("/brand/mavs-favicon.svg", req.url).toString() },
});

export async function GET(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return platform(req);
  const [members, roster, profile] = await Promise.all([
    sb.from("memberships").select("org_id, orgs(id, name)").eq("user_id", user.id),
    sb.from("labor_roster").select("user_id").eq("user_id", user.id).limit(1),
    sb.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  const choice = faviconChoice((members.data ?? []).length, (roster.data ?? []).length > 0, !!members.error || !!roster.error);
  if (choice === "platform") return platform(req);
  if (choice === "company") {
    const member = (members.data ?? [])[0] as unknown as { org_id: string; orgs: { name: string } | null };
    if (featureOn("company_branding")) {
      const { data, error } = await sb.rpc("get_org_branding", { p_org: member.org_id });
      const row = !error && Array.isArray(data) && data.length === 1
        ? data[0] as { org_id: string; has_logo: boolean; logo_version: number } : null;
      const path = row?.org_id === member.org_id && row.has_logo ? logoPath(member.org_id, row.logo_version) : null;
      // Existing company-logo route rechecks membership and the branding switch on every request.
      if (path) return new Response(null, { status: 307, headers: { ...headers, Location: new URL(path, req.url).toString() } });
    }
    return fallback(member.orgs?.name ?? "Company");
  }
  const { data, error } = await sb.rpc("get_my_favicon");
  const row = !error && Array.isArray(data) && data.length === 1
    ? data[0] as { width: number; height: number; rgba: string } : null;
  if (row) {
    const pixels = { width: row.width, height: row.height, rgba: byteaToBytes(row.rgba) };
    if (validPixels(pixels)) {
      const png = encodePng(pixels);
      if (decodePng(png).ok) return new Response(png as unknown as BodyInit, { headers: { ...headers, "Content-Type": "image/png" } });
    }
  }
  return fallback(profile.data?.full_name ?? "Personal");
}
