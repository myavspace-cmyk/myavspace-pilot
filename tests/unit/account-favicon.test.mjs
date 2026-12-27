import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = p => readFileSync(p, "utf8");

test("browser icons no longer read personal logos", () => {
  const route = read("src/app/api/account-favicon/route.ts");
  assert.doesNotMatch(route, /get_my_favicon|personal_favicons/);
  assert.match(route, /get_org_branding/);
  assert.match(route, /members\.length === 1/);
  assert.match(route, /return company\(\)/);
  assert.equal(existsSync("src/app/profile/PersonalFaviconEditor.tsx"), false);
  assert.doesNotMatch(read("src/app/profile/page.tsx"), /PersonalFaviconEditor/);
});
test("personal logo writes are revoked without deleting existing data", () => {
  const sql = read("supabase/migrations/20261227090000_ui_customization.sql");
  assert.match(sql, /revoke execute on function public\.set_my_favicon\(integer,integer,bytea\) from authenticated/);
  assert.match(sql, /to_regprocedure\('public\.set_my_favicon\(integer,integer,bytea\)'\) is not null/);
  assert.doesNotMatch(sql, /drop table.*personal_favicons/i);
});
