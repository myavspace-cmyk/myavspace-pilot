// Email verification (supabase/migrations/20261228010000_email_verification.sql). Server only.
// An account is verified when one person proves both the inbox (emailed code, sign-in link or reset link) and the
// password, in one step. The database checks both from the session's sign-in methods; this file only runs the steps:
//   1. begin_email_verification()   in the session created by the code or link  -> verified, or a one-time token
//   2. sign in with the password    (a fresh password session for the same account)
//   3. finish_email_verification()  with the token, in the password session       -> verified; other sessions signed out
import type { SupabaseClient } from "@supabase/supabase-js";

type Begin = { status: "verified" } | { status: "needs_password"; token: string; recovery?: boolean };
export type VerifyResult = { ok: true } | { ok: false; error: string; needsPassword?: boolean };

/** Steps 1 to 3. Call right after the code or link signed this browser in. `password` may be omitted to only run step 1. */
export async function completeEmailVerification(sb: SupabaseClient, email: string, password?: string): Promise<VerifyResult> {
  const { data, error } = await sb.rpc("begin_email_verification");
  if (error) return { ok: false, error: error.message };
  const b = data as Begin;
  if (b.status === "verified") return { ok: true };
  if (!password) return { ok: false, error: "Enter your password to finish.", needsPassword: true };
  const signIn = await sb.auth.signInWithPassword({ email, password });
  if (signIn.error) {
    return { ok: false, needsPassword: true,
      error: "The code worked, but that password is wrong. If you didn't create this account, use “Forgot password” to set your own." };
  }
  const fin = await sb.rpc("finish_email_verification", { p_token: b.token });
  if (fin.error) return { ok: false, error: fin.error.message };
  return { ok: true };
}

/** Whether the signed-in person is verified. Before the migration is applied the function doesn't exist: treat as verified
 *  so nothing changes for anyone until it is. */
export async function isEmailVerified(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("my_email_verified");
  if (error) return true;
  return data !== false;
}
