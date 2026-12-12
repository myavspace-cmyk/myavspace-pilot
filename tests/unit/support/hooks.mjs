// Node module hooks so unit tests can import the app's TypeScript/TSX components directly (no Next.js build):
// - "@/..." resolves to src/..., extensionless relative imports resolve to .tsx/.ts/index files;
// - .ts/.tsx under the repository (not node_modules) are transpiled with the project's TypeScript (react-jsx);
// - CSS imports become empty modules; Next.js server/runtime modules are replaced by small stubs (stubs/).
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = new URL("../../../", import.meta.url);
const STUBS = {
  "next/link": "link.mjs", "next/headers": "headers.mjs", "next/navigation": "navigation.mjs", "next/image": "image.mjs",
  "@/lib/supabase/server": "supabase-server.mjs", "@/lib/supabase/browser": "supabase-browser.mjs", "server-only": "empty.mjs", "next/cache": "cache.mjs",
  // Page tests: the app shell, session and ad slot are server components with their own data access.
  "@/app/Shell": "shell.mjs", "@/lib/session": "session.mjs", "@/app/AdSlot": "adslot.mjs",
};
const EXT = ["", ".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts"];
const file = (u) => { for (const e of EXT) { const p = fileURLToPath(u) + e; if (existsSync(p) && statSync(p).isFile()) return pathToFileURL(p).href; } return null; };

export async function resolve(spec, ctx, next) {
  if (STUBS[spec]) return { url: new URL(`./stubs/${STUBS[spec]}`, import.meta.url).href, shortCircuit: true };
  if (spec === "next/server") return next("next/server.js", ctx); // Next ships it without an ESM "exports" entry
  if (spec.endsWith(".css")) return { url: new URL("./stubs/empty.mjs", import.meta.url).href, shortCircuit: true };
  let target = null;
  if (spec.startsWith("@/")) target = new URL("src/" + spec.slice(2), ROOT);
  else if ((spec.startsWith("./") || spec.startsWith("../")) && ctx.parentURL?.startsWith("file:") && !ctx.parentURL.includes("/node_modules/")) target = new URL(spec, ctx.parentURL);
  if (target) { const f = file(target); if (f) return { url: f, shortCircuit: true }; }
  return next(spec, ctx);
}

let ts;
export async function load(url, ctx, next) {
  if (url.startsWith(ROOT.href) && !url.includes("/node_modules/") && /\.(tsx?|mts)$/.test(url)) {
    if (ts === undefined) { try { ts = createRequire(ROOT)("typescript"); } catch { ts = null; } }
    // Without node_modules (local runs), plain .ts falls back to Node's own type stripping; .tsx needs TypeScript.
    if (!ts) { if (url.endsWith(".tsx")) throw new Error("TypeScript is not installed: run npm ci"); return next(url, ctx); }
    const src = await readFile(fileURLToPath(url), "utf8");
    const out = ts.transpileModule(src, { fileName: fileURLToPath(url), compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
    return { format: "module", source: out.outputText, shortCircuit: true };
  }
  return next(url, ctx);
}
