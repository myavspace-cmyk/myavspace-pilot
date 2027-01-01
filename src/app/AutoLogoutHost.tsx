import { cookies } from "next/headers";
import { sessionUser } from "@/lib/session";
import { autoLogoutCookie, effectiveChoice, savedMinutes, signedInAt, SIGN_IN_HANDOFF_COOKIE } from "@/lib/auto-logout";
import AutoLogout, { type SessionBrand } from "./AutoLogout";

const JUST_SIGNED_IN_MS = 5 * 60_000;

// Signed-in pages: hands the saved auto logout time to the browser timer, and says whether the person only just signed
// in and is completing the sign-in handoff. Returning visits can show the session card immediately. No database reads.
export default async function AutoLogoutHost({ admin, brand }: { admin: boolean; brand: SessionBrand }) {
  const { supabase, user } = await sessionUser();
  if (!user) return null;
  const jar = await cookies();
  const choice = effectiveChoice(jar.get(autoLogoutCookie(user.id))?.value, !admin);
  const { data: { session } } = await supabase.auth.getSession();
  const at = signedInAt(session?.access_token);
  return <AutoLogout brand={{ kind: brand.kind, name: brand.name, logoUrl: brand.logoUrl, logoDarkUrl: brand.logoDarkUrl }} uid={user.id} minutes={savedMinutes(choice)} admin={admin} fresh={jar.get(SIGN_IN_HANDOFF_COOKIE)?.value === "1" && at !== null && Date.now() - at < JUST_SIGNED_IN_MS} />;
}
