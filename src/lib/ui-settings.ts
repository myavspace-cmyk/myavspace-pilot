import { createClient } from "@/lib/supabase/server";
import { DEFAULT_UI, parseUi } from "@/lib/ui-customization";

export async function loadUiSettings() {
  const sb = await createClient();
  const [{ data, error }, nav] = await Promise.all([
    sb.rpc("my_ui_customization"), sb.rpc("platform_nav_logo_versions"),
  ]);
  const versions = !nav.error && nav.data && typeof nav.data === "object" ? nav.data as Record<string, unknown> : null;
  const validVersion = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0;
  const navLogoVersions = versions ? { header: validVersion(versions.header), sidebar: validVersion(versions.sidebar),
    sidebar_dark: validVersion(versions.sidebar_dark) } : null;
  if (error || !data || typeof data !== "object") return { settings: { ...DEFAULT_UI }, logoVersion: 0, navLogoVersions };
  const row = data as { settings?: unknown; logoVersion?: number };
  return { settings: parseUi(row.settings), logoVersion: validVersion(row.logoVersion), navLogoVersions };
}
