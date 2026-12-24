// Renders the REAL Approvals page (src/app/approvals/page.tsx) with a fake session. No network, no accounts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let render, Approvals, loadError = null;
try { ({ renderToStaticMarkup: render } = await import("react-dom/server")); ({ default: Approvals } = await import("../../src/app/approvals/page.tsx")); }
catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null }), bad = { data: null, error: { message: "permission denied" } };
const planner = [{ org_id: "pl-1", role: "member", orgs: { id: "pl-1", name: "Bright Events", kind: "planner" } }];
const CR = [{ id: "c1", event_id: "e1", title: "Add a breakout room on day two", details: "Room B, 40 seats", status: "proposed", created_at: "2026-12-10T10:00:00Z", events: { name: "Northwind Summit", start_date: "2026-12-20" } }];
const RV = [{ change_id: "c1", rev_no: 1, lines: [{ label: "Projector package", qty: 1, rate: 900 }], subtotal: 900, tax_rate: 0, total: 900, crew_need: null, impact: null, created_at: "2026-12-11T00:00:00Z" },
  { change_id: "c1", rev_no: 2, lines: [{ label: "Projector package", qty: 1, rate: 1000 }, { label: "V1 Video Engineer", qty: 10, rate: 55 }], subtotal: 1550, tax_rate: 0, total: 1550, crew_need: "1 V1, 10 h", impact: "Load-in 1 h earlier", created_at: "2026-12-12T00:00:00Z" }];
async function visit({ memberships = planner, tables = { change_requests: ok(CR), change_revisions: ok(RV) }, flag = "change_approvals" } = {}) {
  process.env.MAVS_FEATURES = flag;
  const sb = fakeSupabase({ tables });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1" }, profile: { full_name: "Pat" }, memberships, membershipsError: false, freelancerOf: [], isFreelancer: false };
  try { return { html: render(await Approvals({ searchParams: Promise.resolve({}) })), sb }; } catch (e) { return { thrown: String(e.message), sb }; }
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("switch off: the page doesn't exist (404) and nothing is read", { skip }, async () => {
  const r = await visit({ flag: "" }); assert.match(r.thrown, /notFound/); assert.equal(r.sb.calls.length, 0);
});
test("planner: latest revision, lines, total, impact; Approve states the amount", { skip }, async () => {
  const { html } = await visit(); const t = text(html);
  assert.equal((html.match(/data-testid="approval-card"/g) ?? []).length, 1);
  assert.match(t, /Northwind Summit · .* · revision 2/); assert.match(t, /Approve \$1,550\.00/); assert.match(t, /Load-in 1 h earlier/);
  assert.match(html, /name="rev" value="2"/); assert.doesNotMatch(html, /name="rev" value="1"/);
});
test("nothing waiting: empty state", { skip }, async () => {
  const t = text((await visit({ tables: { change_requests: ok([]) } })).html); assert.match(t, /Nothing waiting for your approval/);
});
test("failed reads: error, never 'nothing waiting'", { skip }, async () => {
  for (const tables of [{ change_requests: bad }, { change_requests: ok(CR), change_revisions: bad }]) {
    const { html } = await visit({ tables }); assert.match(html, /data-testid="approvals-error"/); assert.doesNotMatch(html, /approvals-empty|approval-card/);
  }
});
test("not a planner: told so, no change data read", { skip }, async () => {
  const r = await visit({ memberships: [{ org_id: "p1", role: "member", orgs: { id: "p1", name: "Northstar", kind: "production" } }] });
  assert.match(r.html, /approvals-not-planner/); assert.ok(!r.sb.calls.some((c) => c[0] === "change_requests"));
});
