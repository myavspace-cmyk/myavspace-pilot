import type { SupabaseClient } from "@supabase/supabase-js";

export type PersonPhoto = { avatar_path: string | null; avatar_pos: string | null };

// Batch reads use the caller's profile RLS. Directory and bulletin results can
// be visible through their own scoped RPCs even when the profile row is not.
export async function loadPersonPhotos(sb: SupabaseClient, ids: string[], context?: "directory" | "bulletin"): Promise<Map<string, PersonPhoto>> {
  const out = new Map<string, PersonPhoto>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const { data, error } = context
      ? await sb.rpc("listed_person_photos", { p_ids: batch, p_context: context })
      : await sb.from("profiles").select("id, avatar_path, avatar_pos").in("id", batch);
    if (error) continue;
    for (const row of (data ?? []) as (PersonPhoto & { id: string })[]) {
      if (batch.includes(row.id)) out.set(row.id, { avatar_path: row.avatar_path, avatar_pos: row.avatar_pos });
    }
  }
  return out;
}
