import type { requireUser } from "@/lib/session";
import type { BrandingRow, BrandingStatus } from "@/app/team/BrandingEditor";

// Branding settings for the companies this admin runs: "not-applied" (database update missing), "off" (switched off in
// the database) or "on" with each company's current row (absent = never saved, version 0).
export async function loadBrandingSettings(sb: Awaited<ReturnType<typeof requireUser>>["supabase"], orgIds: string[]): Promise<{ status: BrandingStatus; rows: BrandingRow[] }> {
  const on = await sb.rpc("org_branding_available");
  if (on.error) return { status: "not-applied", rows: [] };
  if (on.data !== true) return { status: "off", rows: [] };
  const res = await Promise.all(orgIds.map((id) => sb.rpc("get_org_branding", { p_org: id })));
  const rows = res.flatMap((r) => (!r.error && Array.isArray(r.data) ? (r.data as BrandingRow[]) : []));
  return { status: "on", rows };
}
