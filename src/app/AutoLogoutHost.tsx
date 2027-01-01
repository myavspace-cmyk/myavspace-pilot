import { cookies } from "next/headers";
import { sessionUser } from "@/lib/session";
import { autoLogoutCookie, effectiveChoice, savedMinutes, signedInAt } from "@/lib/auto-logout";
import AutoLogout, { type SessionBrand } from "./AutoLogout";

const JUST_SIGNED_IN_MS = 5 * 60_000;

// Signed-in pages: hands the saved auto logout time to the browser timer, and says whether the person only just signed
// in (so "You're still logged in" isn't shown to someone who typed a password a moment ago). No database reads.
export default async function AutoLogoutHost({ admin, brand }: { admin: boolean; brand: SessionBrand }) {
  const { supabase, user } = await sessionUser();
  if (!user) return null;
  const choice = effectiveChoice((await cookies()).get(autoLogoutCookie(user.id))?.value, !admin);
  const { data: { session } } = await supabase.auth.getSession();
  const at = signedInAt(session?.access_token);
  return <AutoLogout brand={{ kind: brand.kind, name: brand.name, logoUrl: brand.logoUrl }} uid={user.id} minutes={savedMinutes(choice)} admin={admin} fresh={at !== null && Date.now() - at < JUST_SIGNED_IN_MS} />;
}
