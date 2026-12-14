// Compares the throwaway stack's schema (stdin: output of schema-parity.sql) with production's fingerprint.
// Exit 1 with a short list of differences. Known, accepted differences go in ALLOW with a reason.
import { readFileSync } from "node:fs";
const ALLOW = {}; // e.g. { "functions:foo(uuid)": "applied in prod by #NN, file lands with #NN" }
let input = ""; for await (const c of process.stdin) input += c;
const local = JSON.parse(input.trim()); const prod = JSON.parse(readFileSync(new URL("./fixtures/prod-schema-fingerprint.json", import.meta.url), "utf8"));
const diffs = [];
for (const part of ["functions", "columns", "policies"]) {
  const a = prod[part] ?? {}, b = local[part] ?? {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const id = `${part}:${k}`; if (ALLOW[id]) continue;
    if (!(k in b)) diffs.push(`missing in repo build: ${id}`); else if (!(k in a)) diffs.push(`not in production: ${id}`); else if (a[k] !== b[k]) diffs.push(`differs: ${id}`);
  }
}
const ra = new Set(prod.rls), rb = new Set(local.rls ?? []);
for (const t of ra) if (!rb.has(t) && !ALLOW[`rls:${t}`]) diffs.push(`RLS off in repo build: ${t}`);
for (const t of rb) if (!ra.has(t) && !ALLOW[`rls:${t}`]) diffs.push(`RLS on only in repo build: ${t}`);
console.log(`schema parity: ${Object.keys(prod.functions).length} functions, ${Object.keys(prod.columns).length} tables, ${Object.keys(prod.policies).length} policies checked; ${diffs.length} difference(s)`);
for (const d of diffs.slice(0, 200)) console.log("  " + d);
process.exit(diffs.length ? 1 : 0);
