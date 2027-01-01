import type { SupabaseClient } from "@supabase/supabase-js";

// Short-lived links to private group photos. Storage rules decide which ones this person may open.
export async function groupPhotoUrls(sb: SupabaseClient, paths: (string | null)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  if (!list.length) return new Map();
  const { data } = await sb.storage.from("group-photos").createSignedUrls(list, 3600);
  const out = new Map<string, string>();
  for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
  return out;
}
