// "@/lib/session" for page tests: requireUser() returns the fixture session set by the test (globalThis.__TEST_SESSION__).
export async function requireUser() {
  if (!globalThis.__TEST_SESSION__) throw new Error("set globalThis.__TEST_SESSION__");
  return globalThis.__TEST_SESSION__;
}
export function errMsg(e) { return e instanceof Error ? e.message : String(e); }
