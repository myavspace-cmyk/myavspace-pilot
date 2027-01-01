import type { requireUser } from "@/lib/session";
import type { BrandingRow, BrandingStatus } from "@/app/team/BrandingEditor";

// Branding settings for the companies this admin runs: "not-applied" (database update missing), "off" (switched off in
// the database) or "on" with each company's current row (absent = never saved, version 0).
export async function loadBrandingSettings(sb: Awaited<ReturnType<typeof requireUser>>["supabase"], orgIds: string[]): Promise<{ status: BrandingStatus; rows: BrandingRow[]; themesAvailable?: boolean }> {
  const on = await sb.rpc("org_branding_available");
  if (on.error) return { status: "not-applied", rows: [] };
  if (on.data !== true) return { status: "off", rows: [] };
  if (!orgIds.length) return { status: "on", rows: [], themesAvailable: false };
  // Probe the new reader without changing access or enabling branding. Older databases keep the original editor.
  const probe = await sb.rpc("get_org_branding_themes", { p_org: orgIds[0] });
  const themesAvailable = !probe.error && Array.isArray(probe.data);
  const res = await Promise.all(orgIds.map((id, i) => themesAvailable
    ? i === 0 ? Promise.resolve(probe) : sb.rpc("get_org_branding_themes", { p_org: id })
    : sb.rpc("get_org_branding", { p_org: id })));
  const rows = res.flatMap((r) => (!r.error && Array.isArray(r.data) ? (r.data as BrandingRow[]) : []));
  return { status: "on", rows, themesAvailable };
}
