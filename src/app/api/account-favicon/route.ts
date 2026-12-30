import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { logoPath } from "@/lib/brand";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-origin",
};
const platform = (req: Request) => new Response(null, {
  status: 307, headers: { ...headers, Location: new URL("/brand-logo/favicon-white.svg", req.url).toString() },
});
const company = () => new Response(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#52525b"/><path fill="white" d="M12 54V18l20-9 20 9v36H36V42h-8v12zm8-30v6h7v-6zm17 0v6h7v-6zm-17 10v6h7v-6zm17 0v6h7v-6z"/></svg>',
  { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8" } },
);
export async function GET(req: Request) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return platform(req);
  const { data: members, error } = await sb.from("memberships").select("org_id").eq("user_id", user.id);
  if (error) return company();
  if (!members?.length) return platform(req);
  if (members.length === 1 && featureOn("company_branding")) {
    const org = members[0].org_id as string;
    const { data, error: e } = await sb.rpc("get_org_branding", { p_org: org });
    const row = !e && Array.isArray(data) && data.length === 1
      ? data[0] as { org_id: string; has_logo: boolean; logo_version: number } : null;
    const path = row?.org_id === org && row.has_logo ? logoPath(org, row.logo_version) : null;
    if (path) return new Response(null, { status: 307, headers: { ...headers, Location: new URL(path, req.url).toString() } });
  }
  return company();
}
