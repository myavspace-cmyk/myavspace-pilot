// Landing tests only: the server actions create their own Supabase client, so point "@/lib/supabase/server" at the
// current test session's fake client. (Kept separate from the shared test harness so PR #27 stays independent.)
export async function resolve(spec, ctx, next) {
  if (spec === "@/lib/supabase/server") return { url: new URL("./server-client.mjs", import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
