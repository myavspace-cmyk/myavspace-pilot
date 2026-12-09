import Landing from "@/app/landing/Landing";
import { createClient } from "@/lib/supabase/server";
import type { LandingContent } from "@/lib/landing";

// Admin-only preview of the landing page DRAFT (inside the admin area, so the admin gate applies).
export const dynamic = "force-dynamic";
export default async function LandingPreview() {
  const sb = await createClient();
  const [{ data, error }, { data: pub }] = await Promise.all([sb.rpc("admin_landing"), sb.rpc("landing_public")]);
  if (error || !data) return <p style={{ padding: 24 }}>Your admin role doesn&apos;t include content.</p>;
  const p = pub as LandingContent | null;
  return <Landing preview c={{ ...(data as { draft: LandingContent }).draft, pages: p?.pages, contact: p?.contact }} />;
}
