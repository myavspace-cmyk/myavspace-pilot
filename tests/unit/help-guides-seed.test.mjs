import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261225000100_help_guides_seed.sql", "utf8");
const quoted = "'(?:''|[^'])*'";
const pattern = new RegExp("\\((" + [quoted, quoted, quoted, quoted].join(" *, *") +
  ") *, *(array\\[(?:" + quoted + ")\\]|array\\[\\]::text\\[\\]) *, *(\\d+)\\)", "g");
const rows = [...sql.matchAll(pattern)].map((m) => {
  const strings = [...m[1].matchAll(new RegExp(quoted, "g"))].map(([s]) => s.slice(1, -1).replace(/''/g, "'"));
  return { kind: strings[0], slug: strings[1], title: strings[2], body: strings[3],
    audience: m[2].includes("'") ? m[2].split("'")[1] : "", sort: Number(m[3]) };
});

test("starter content covers every account with a guide and relevant FAQs", () => {
  assert.equal(rows.length, 27);
  for (const audience of ["planner", "production", "labor", "freelancer", "internal"]) {
    assert.equal(rows.filter(r => r.audience === audience && r.kind === "onboarding").length, 1, audience);
    assert.ok(rows.filter(r => r.audience === audience && r.kind === "faq").length >= 3, audience);
  }
  assert.equal(rows.filter(r => !r.audience && r.kind === "faq").length, 3);
  assert.equal(new Set(rows.map(r => r.kind + ":" + r.slug)).size, rows.length);
});

test("guide links point to existing application routes", () => {
  for (const row of rows) {
    assert.ok(row.title && row.body);
    for (const [, path] of row.body.matchAll(/\]\((\/[^)]+)\)/g)) {
      const route = path.split("?")[0];
      assert.ok(existsSync("src/app" + route + "/page.tsx"), row.slug + " " + route);
    }
  }
});

test("seeding preserves existing edits and uses the managed publishing system", () => {
  assert.match(sql, /on conflict \(kind, slug\) do nothing/);
  assert.match(sql, /from inserted i join seed/);
  assert.match(sql, /insert into public\.content_versions/);
  assert.doesNotMatch(sql, /do update|delete from/i);
  const help = readFileSync("src/app/help/page.tsx", "utf8");
  const admin = readFileSync("src/app/admin/content/page.tsx", "utf8");
  assert.match(help, /permissions\.includes\("content"\)/);
  assert.match(admin, /\/admin\/content\/new\?kind=faq/);
});
