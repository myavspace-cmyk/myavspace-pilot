// "@/lib/session" for page tests: requireUser() returns the fixture session set by the test (globalThis.__TEST_SESSION__).
export async function requireUser() {
  if (!globalThis.__TEST_SESSION__) throw new Error("set globalThis.__TEST_SESSION__");
  return globalThis.__TEST_SESSION__;
}
// Same as src/lib/session.ts: the message of any error-like object (Supabase errors are plain objects), "ERROR:" prefix removed.
export function errMsg(e) { const m = e?.message ?? String(e); return String(m).replace(/^.*?ERROR:\s*/, ""); }
