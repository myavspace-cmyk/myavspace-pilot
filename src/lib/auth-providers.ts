import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";

// Social sign-in providers MyAVSpace supports. "azure" is Supabase's name for Microsoft.
export const PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "apple", label: "Apple" },
  { id: "azure", label: "Microsoft" },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]["id"];

// Which providers are actually switched on and configured in Supabase Auth (public settings endpoint, cached 5 minutes).
// A button only shows when the provider is configured here AND an admin turned it on in Content Management.
export async function configuredProviders(): Promise<Record<ProviderId, boolean>> {
  const none = { google: false, apple: false, azure: false };
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY }, next: { revalidate: 300 } });
    if (!r.ok) return none;
    const j = (await r.json()) as { external?: Record<string, boolean> };
    return { google: !!j.external?.google, apple: !!j.external?.apple, azure: !!j.external?.azure };
  } catch { return none; }
}
