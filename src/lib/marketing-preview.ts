import { SITE_URL } from "@/lib/env";
import type { createClient } from "@/lib/supabase/server";

// What a designed marketing email preview needs to look like the delivered email: the real site address and the
// platform name, mailing address and support email the email worker uses (platform_public, readable by everyone).
export type PreviewContext = { appUrl: string; name: string; address: string; support: string; appearance?: unknown };
export async function previewContext(sb: Awaited<ReturnType<typeof createClient>>): Promise<PreviewContext> {
  const [{ data }, { data: appearance }] = await Promise.all([sb.rpc("platform_public"), sb.rpc("admin_email_design_preview")]);
  const p = (data ?? {}) as { name?: string | null; mailing_address?: string | null; support_email?: string | null };
  return { appearance: appearance ?? undefined, appUrl: SITE_URL, name: p.name || "MyAVSpace", address: p.mailing_address ?? "", support: p.support_email ?? "" };
}

