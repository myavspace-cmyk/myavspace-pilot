export async function createClient() {
  const s = globalThis.__TEST_SESSION__;
  if (s?.supabase) return s.supabase;
  throw new Error("Set globalThis.__TEST_SESSION__");
}
