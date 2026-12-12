// Shell integration tests only: load the REAL app Shell instead of the shared test stub. Every other stub stays.
export async function resolve(spec, ctx, next) {
  if (spec === "@/app/Shell") return { url: new URL("../../../src/app/Shell.tsx", import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
