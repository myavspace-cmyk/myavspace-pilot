"use server";
import { createClient } from "@/lib/supabase/server";
import { SITE_URL } from "@/lib/env";
import { SHARE_WORKSTATIONS, UUID, validShareData, type ShareAction, type ShareWorkstation } from "@/lib/share-marketing";

export async function getShareDashboard(workstation: ShareWorkstation) {
  if (!SHARE_WORKSTATIONS.includes(workstation)) return { error: "Unknown workstation." } as const;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Please sign in to share." } as const;
  const { data, error } = await sb.rpc("share_dashboard", { p_workstation: workstation });
  if (error || !validShareData(data)) return { error: "Sharing is unavailable right now. Please try again later." } as const;
  return { data, link: SITE_URL + "/r/" + data.code } as const;
}

export async function logShareAction(code: string, action: ShareAction) {
  if (!UUID.test(code) || !["copy", "sms", "email", "native", "qr"].includes(action)) return;
  const sb = await createClient();
  await sb.rpc("share_log_action", { p_code: code, p_action: action });
}
