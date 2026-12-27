import test from "node:test";
import assert from "node:assert/strict";
import { faviconChoice, initialsIcon } from "../../src/lib/account-favicon.ts";

test("independent freelancers use MyAVSpace and company members use their company", () => {
  assert.equal(faviconChoice(0, true), "platform");
  assert.equal(faviconChoice(1, false), "company");
  assert.equal(faviconChoice(1, true), "company");
});
test("other accounts and ambiguous or failed lookups use personal icons", () => {
  assert.equal(faviconChoice(0, false), "personal");
  assert.equal(faviconChoice(2, false), "personal");
  assert.equal(faviconChoice(1, true, true), "personal");
});
test("initials cannot inject SVG markup", () => {
  const svg = initialsIcon('<script>alert("x")</script>');
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes(">SS</text>"));
  assert.ok(initialsIcon("").includes(">?</text>"));
});

test("personal icon storage is scoped to the signed-in account", async () => {
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(new URL("../../supabase/migrations/20261226080000_personal_favicon.sql", import.meta.url), "utf8");
  assert.match(sql, /alter table public\.personal_favicons enable row level security/i);
  assert.match(sql, /revoke all on public\.personal_favicons from public, anon, authenticated, service_role/i);
  assert.match(sql, /where f\.user_id = auth\.uid\(\)/i);
  assert.match(sql, /values \(uid, p_width, p_height, p_rgba\)/i);
  assert.match(sql, /octet_length\(p_rgba\) <> p_width \* p_height \* 4/i);
  assert.match(sql, /revoke all on function public\.set_my_favicon\(integer, integer, bytea\) from public, anon, authenticated, service_role/i);
});
