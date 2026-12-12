// "@/lib/supabase/server" in unit tests: the fake client of the current test session (globalThis.__TEST_SESSION__),
// so pages that create their own client (the home page's signed-out check) use the same fixtures.
export async function createClient() {
  const s = globalThis.__TEST_SESSION__;
  if (s?.supabase) return s.supabase;
  throw new Error("Use the fake Supabase client in unit tests");
}
