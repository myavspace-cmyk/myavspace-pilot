import { test } from "node:test";
import assert from "node:assert/strict";
import { clientType, clientQuery, clientFilterUrl, matchesClient, clientPage, CLIENT_PAGE_SIZE } from "../../src/lib/ae-client-directory.ts";

const production = { id: "1", name: "Áudio North", email: "admin@example.test", category: "production" };
const labor = { id: "2", name: "Crew One", email: "crew@example.test", category: "labor" };
const planner = { id: "3", name: "Event Partners", email: "planner@example.test", category: "planner" };

test("only the three requested account types are searchable", () => {
  for (const c of [production, labor, planner]) assert.equal(matchesClient(c, "", "all"), true);
  assert.equal(matchesClient({ ...production, category: "freelancer" }, "", "all"), false);
  assert.equal(clientType("__proto__"), "all");
  assert.equal(clientType("labor"), "labor");
});
test("search matches names, emails, account labels and accented text", () => {
  assert.equal(matchesClient(production, "audio north", "all"), true);
  assert.equal(matchesClient(labor, "crew@example", "labor"), true);
  assert.equal(matchesClient(planner, "event planner", "all"), true);
  assert.equal(matchesClient(labor, "crew", "production"), false);
  assert.equal(matchesClient(planner, "missing", "all"), false);
  assert.equal(clientQuery("  " + "x".repeat(150)).length, 120);
});
test("pagination bounds invalid and out-of-range pages", () => {
  const items = Array.from({ length: CLIENT_PAGE_SIZE + 2 }, (_, i) => i);
  assert.deepEqual(clientPage(items, "2").items, [CLIENT_PAGE_SIZE, CLIENT_PAGE_SIZE + 1]);
  assert.equal(clientPage(items, "999").page, 2);
  for (const p of ["-1", "no", "0", "999999999999999999999"]) assert.equal(clientPage(items, p).page, 1);
  assert.deepEqual(clientPage([], "2"), { items: [], page: 1, pages: 1, total: 0 });
});


test("automatic filters retain staff, encode search and reset pagination", () => {
  assert.equal(clientFilterUrl("staff-1", " North AV ", "planner"),
    "/admin/account-executives?staff=staff-1&client_q=North+AV&client_type=planner");
  assert.equal(clientFilterUrl("staff-1", "", "all"), "/admin/account-executives?staff=staff-1");
  assert.equal(clientFilterUrl("staff-1", "A&B", "__proto__"),
    "/admin/account-executives?staff=staff-1&client_q=A%26B");
});
