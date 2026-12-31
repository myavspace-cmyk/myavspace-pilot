// "@/lib/session" for page tests: requireUser() returns the fixture session set by the test (globalThis.__TEST_SESSION__).
export async function requireUser() {
  if (!globalThis.__TEST_SESSION__) throw new Error("set globalThis.__TEST_SESSION__");
  return globalThis.__TEST_SESSION__;
}
// Same as src/lib/session.ts: the message of any error-like object (Supabase errors are plain objects), "ERROR:" prefix removed.
export function errMsg(e) { const m = e?.message ?? String(e); return String(m).replace(/^.*?ERROR:\s*/, ""); }
// Same as src/lib/session.ts sessionUser(): the request's client and its signed-in user (from the stubbed client).
import { createClient } from "./supabase-server.mjs";
export async function sessionUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}
