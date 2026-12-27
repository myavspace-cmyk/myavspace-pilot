import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { myAdmin, routeFor } from "@/lib/admin";
import { redirect } from "next/navigation";
import { parseUi } from "@/lib/ui-customization";
import CustomizationEditor from "./CustomizationEditor";
import { saveCustomization, savePlatformLogo } from "./actions";
import PlatformLogoEditor from "./PlatformLogoEditor";
import { parsePlatformLogoAssets } from "@/lib/platform-logo-assets";
import "./customization.css";

export const dynamic = "force-dynamic";
export default async function Customization({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser();
  const admin = await myAdmin();
  if (!admin || admin.role !== "super_admin") redirect("/");
  if (admin.state !== "ok") redirect(routeFor(admin.state, "/admin/customization"));
  const [{ data, error }, logoResult] = await Promise.all([
    s.supabase.rpc("admin_ui_customization"), s.supabase.rpc("admin_platform_logo_assets"),
  ]);
  const assets = !logoResult.error ? parsePlatformLogoAssets(logoResult.data) : null;
  const row = data as { settings: unknown; version: number; logoVersion: number } | null;
  const sp = await searchParams;
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/customization" title="Customization">
    <div className="head"><div><h1>Customization</h1><p className="sub">Manage navigation, logos and phone app settings.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error || !row ? <p className="empty">Customization is unavailable. The database update must be applied first.</p> :
      <CustomizationEditor initial={parseUi(row.settings)} version={row.version} action={saveCustomization} />}
    {assets ? <PlatformLogoEditor assets={assets} action={savePlatformLogo} /> :
      <p className="empty">Separate logo settings are unavailable until the database update is applied.</p>}
  </Shell>;
}
