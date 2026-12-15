// Migration history reconciliation (#51): the repository's migration files must match production's migration history
// (supabase/prod-migration-history.json, captured read-only) one to one, by version and name. Files newer than the last
// production record are allowed (written, not yet applied). No database access.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const hist = JSON.parse(readFileSync("supabase/prod-migration-history.json", "utf8")).records;
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const parse = (f) => { const m = /^(\d{14})_(.+)\.sql$/.exec(f); return m && { version: m[1], name: m[2] }; };

test("every migration file is named <14-digit version>_<name>.sql and versions are unique", () => {
  const vs = files.map((f) => { const p = parse(f); assert.ok(p, f); return p.version; });
  assert.equal(new Set(vs).size, vs.length);
});
test("every production record has exactly its file (same version and name)", () => {
  assert.equal(hist.length, 72);
  const missing = hist.filter((r) => !files.includes(`${r.version}_${r.name}.sql`)).map((r) => `${r.version}_${r.name}`);
  assert.deepEqual(missing, []);
});
test("no repo file sits inside production's history without a record (only newer, not-yet-applied files allowed)", () => {
  const last = hist.map((r) => r.version).sort().at(-1); const known = new Set(hist.map((r) => `${r.version}_${r.name}.sql`));
  const stray = files.filter((f) => !known.has(f) && parse(f).version <= last);
  assert.deepEqual(stray, [], "a file older than production's last migration but not in its history would be skipped or re-run by the CLI");
});
test("restored fix migrations hold exactly the statement production recorded", () => {
  for (const r of hist.filter((x) => x.statement_md5)) {
    const body = readFileSync(`supabase/migrations/${r.version}_${r.name}.sql`, "utf8").split("\n").filter((l, i) => !(i < 2 && l.startsWith("--"))).join("\n").replace(/\n$/, "");
    assert.equal(createHash("md5").update(body).digest("hex"), r.statement_md5, r.name);
  }
});
