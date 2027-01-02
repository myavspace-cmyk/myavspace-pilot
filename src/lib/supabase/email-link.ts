import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";

// Server only. Sends sign-up, verification and reset emails whose link works in ANY browser or device. The normal client
// ties each link to the browser that asked for it, so a link opened in a mail app's own browser confirmed the address but
// never signed the person in, and they got stuck unverified. These links land on /auth/callback, then /auth/finish.
// Keeps no session: never use it for anything but sending email or checking a link.
export const emailLinkClient = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
