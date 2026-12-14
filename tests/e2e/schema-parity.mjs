// Compares the throwaway stack's schema (stdin: output of schema-parity.sql) with production's fingerprint.
// Exit 1 with a short list of differences. Known, accepted differences go in ALLOW with a reason.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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
// Indexes, constraints, triggers, table and function grants: production is stored as a count + checksum per category
// (same method as the fixture note). On a mismatch the repo build's per-object list is written out for diagnosis.
const AGG = ["indexes", "constraints", "triggers", "table_grants", "function_grants"];
for (const part of AGG) {
  const want = prod.aggregates?.[part]; const got = local[part];
  if (!want) { diffs.push(`fixture has no ${part} fingerprint: re-capture it`); continue; }
  if (!got || typeof got !== "object") { diffs.push(`repo build returned no ${part}`); continue; }
  const keys = Object.keys(got).sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y)));
  const md5 = createHash("md5").update(keys.map((k) => `${k}=${got[k]}`).join("\n")).digest("hex");
  if (ALLOW[`${part}:*`]) continue;
  if (keys.length !== want.count || md5 !== want.md5) {
    diffs.push(`differs: ${part} (production ${want.count} objects, repo build ${keys.length})`);
    try { writeFileSync(`schema-parity-${part}.json`, JSON.stringify(got, null, 1)); } catch { /* diagnostics only */ }
  }
}
const ra = new Set(prod.rls), rb = new Set(local.rls ?? []);
for (const t of ra) if (!rb.has(t) && !ALLOW[`rls:${t}`]) diffs.push(`RLS off in repo build: ${t}`);
for (const t of rb) if (!ra.has(t) && !ALLOW[`rls:${t}`]) diffs.push(`RLS on only in repo build: ${t}`);
console.log(`schema parity: ${Object.keys(prod.functions).length} functions, ${Object.keys(prod.columns).length} tables, ${Object.keys(prod.policies).length} policies, ${AGG.map((p) => `${prod.aggregates?.[p]?.count ?? 0} ${p}`).join(", ")} checked; ${diffs.length} difference(s)`);
for (const d of diffs.slice(0, 200)) console.log("  " + d);
process.exit(diffs.length ? 1 : 0);
