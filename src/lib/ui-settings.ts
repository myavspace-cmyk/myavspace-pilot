import { createClient } from "@/lib/supabase/server";
import { DEFAULT_UI, parseUi } from "@/lib/ui-customization";

export async function loadUiSettings() {
  const sb = await createClient();
  const { data, error } = await sb.rpc("my_ui_customization");
  if (error || !data || typeof data !== "object") return { settings: { ...DEFAULT_UI }, logoVersion: 0 };
  const row = data as { settings?: unknown; logoVersion?: number };
  return { settings: parseUi(row.settings), logoVersion: Number.isSafeInteger(row.logoVersion) && (row.logoVersion ?? 0) > 0 ? row.logoVersion! : 0 };
}
