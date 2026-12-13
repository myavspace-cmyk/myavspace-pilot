// The public landing page's Warehouse Management card links to /warehouse. This checks who that link works for,
// using the REAL warehouse page with a fake session per account type (no network, no database).
//   production company office staff and admins (sees_gear) -> the warehouse page;
//   planners, labor providers, independent freelancers, in-house technicians -> sent back to their home page;
//   signed-out visitors -> the sign-in page (proxy: /warehouse is not a public path).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let render, Warehouse, L, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: Warehouse } = await import("../../src/app/warehouse/page.tsx"));
  L = await import("../../src/lib/landing.ts");
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const org = (kind) => ({ org_id: `${kind}-1`, role: "member", orgs: { id: `${kind}-1`, name: `Acme ${kind}`, kind } });
async function visit(memberships, seesGear, { roster = [] } = {}) {
  const sb = fakeSupabase({ rpc: { sees_gear: { data: seesGear, error: null }, is_warehouse: { data: false, error: null } },
    tables: { inventory_items: { data: [{ id: "i1", name: "Line array cabinet", department_id: null, quantity: 12, notes: null, active: true }], error: null } } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1" }, profile: { full_name: "Pat" }, memberships, membershipsError: false, freelancerOf: roster, isFreelancer: roster.length > 0 };
  try { return { html: render(await Warehouse({ searchParams: Promise.resolve({}) })), to: null, sb }; }
  catch (e) { const m = /redirect\(([^)]*)\)/.exec(String(e.message)); if (!m) throw e; return { html: "", to: m[1], sb }; }
}

test("Landing card points at the warehouse tools", { skip }, () => {
  assert.equal(L.WAREHOUSE_CATEGORY.link, "/warehouse"); assert.match(L.WAREHOUSE_CATEGORY.desc, /production company/i);
});
test("Production company office staff and admins open the warehouse", { skip }, async () => {
  const r = await visit([org("production")], true);
  assert.equal(r.to, null, "no redirect"); assert.match(r.html, /Line array cabinet/, "inventory is shown");
  assert.ok(r.sb.calls.some((c) => c[1] === "sees_gear" && c[2].p_org === "production-1"), "access checked against the company");
});
test("Production company with a second, gear-visible company still opens it", { skip }, async () => {
  const r = await visit([org("production"), { ...org("production"), org_id: "production-2" }], true);
  assert.equal(r.to, null);
});
for (const [who, mems, roster] of [["Event planners", [org("planner")], []], ["Labor providers", [org("labor")], []],
  ["Independent freelancers", [], [{ labor_org: "labor-1", orgs: { id: "labor-1", name: "Lakeside Labor" } }]]]) {
  test(`${who} are sent to their home page (no warehouse)`, { skip }, async () => {
    const r = await visit(mems, false, { roster }); assert.equal(r.to, "/");
    assert.ok(!r.sb.calls.some((c) => c[0] === "inventory_items"), "no inventory is read");
  });
}
test("In-house technicians of a production company are sent home (sees_gear is false for them)", { skip }, async () => {
  const r = await visit([org("production")], false); assert.equal(r.to, "/");
});
test("Signed-out visitors go to sign-in: /warehouse is not a public path", () => {
  const proxy = readFileSync("src/proxy.ts", "utf8");
  const pub = /const PUBLIC = \[([^\]]*)\]/.exec(proxy)?.[1] ?? "";
  assert.ok(pub.length > 0); assert.doesNotMatch(pub, /warehouse/);
  assert.match(proxy, /url\.pathname = adminArea \? "\/mavs-admin\/login" : "\/login"/);
});
