// Quote requests and workspaces: with the feature on, the active planning company is named explicitly
// (create_brief_for); off, the original create_brief is called unchanged; a non-planner workspace is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";
let session = null, act = null;
try { session = await import("../../src/lib/session.ts"); act = await import("../../src/app/find-av/actions.ts"); } catch (e) { if (process.env.CI) throw e; }
const skip = !act && !process.env.CI ? "TypeScript stubs not available here" : false;
const ok = (d) => ({ data: d, error: null });
const U = "11111111-1111-1111-1111-111111111111", P1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", P2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", PR = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const M = [{ org_id: P1, role: "member", orgs: { id: P1, name: "Acme", kind: "planner" } }, { org_id: P2, role: "member", orgs: { id: P2, name: "Bravo", kind: "planner" } },
  { org_id: PR, role: "member", orgs: { id: PR, name: "Northwind", kind: "production" } }];
async function run(cookie, flag, posted) {
  const sb = fakeSupabase({ user: { id: U }, tables: { profiles: ok({ id: U }), memberships: ok(M), labor_roster: ok([]) }, rpc: { feature_on: ok(flag), create_brief: ok("b"), create_brief_for: ok("b") } });
  globalThis.__TEST_SESSION__ = { supabase: sb }; globalThis.__TEST_COOKIES__ = cookie ? { ws: cookie } : {};
  globalThis.__TEST_SESSION__ = await session.requireUser();
  const f = new FormData(); for (const [k, v] of [["title", "Gala"], ["start", "2027-01-10"], ["org", PR], ...(posted ? [["planner", posted]] : [])]) f.append(k, v);
  let msg = ""; try { await act.requestQuotes(f); } catch (e) { msg = decodeURIComponent(String(e.message).replace(/\+/g, " ")); }
  return { call: sb.calls.find((c) => c[0] === "rpc" && /^create_brief/.test(c[1])), msg };
}
test("quote requests: explicit planning company when workspaces are on; original call when off; wrong workspace refused", { skip }, async () => {
  let r = await run(`${U}:${P2}`, true, P2); assert.equal(r.call[1], "create_brief_for"); assert.equal(r.call[2].p_planner, P2, "active planning company named");
  r = await run(null, true, P1); assert.equal(r.call[2].p_planner, P1, "no cookie: validated default company");
  r = await run(`${U}:${P2}`, true, P1); assert.equal(r.call, undefined, "stale form (rendered under Acme, now Bravo): nothing filed"); assert.match(r.msg, /another workspace/);
  r = await run(`${U}:${P2}`, true); assert.equal(r.call, undefined, "form without the rendered company: refused");
  r = await run(`${U}:${PR}`, true); assert.equal(r.call, undefined); assert.match(r.msg, /Switch to your planning company/);
  r = await run(`${U}:${P2}`, false); assert.equal(r.call[1], "create_brief"); assert.equal("p_planner" in r.call[2], false, "feature off: original function, unchanged arguments");
});
