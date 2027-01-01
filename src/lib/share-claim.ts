import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SHARE_COOKIE, UUID } from "./share-marketing";

// Attribution never prevents sign-in. Keep the cookie on a transient database error for a later retry.
export async function claimShareVisit(sb: SupabaseClient) {
  try {
    const jar = await cookies();
    const visit = jar.get(SHARE_COOKIE)?.value;
    if (!visit || !UUID.test(visit)) return;
    const { error } = await sb.rpc("share_claim_visit", { p_visit: visit });
    if (!error) jar.delete(SHARE_COOKIE);
  } catch { /* Attribution is optional. */ }
}
