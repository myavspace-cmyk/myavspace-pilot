// Auto logout tests: run the REAL proxy, sign-out route, activity route, Settings action and sign-out rules against an
// in-memory auth server (world.mjs). Only the framework and Supabase packages are replaced.
const MAP = { "next/server": "next-server.mjs", "@supabase/ssr": "supabase-ssr.mjs", "next/headers": "next-headers.mjs", "@/lib/supabase/server": "supabase-server.mjs" };
export async function resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: new URL(`./${MAP[spec]}`, import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
