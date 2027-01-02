// Financial privacy gates (src/lib/finance-access.ts) and where they're wired. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientFinanceAccess, orgFinanceAccess } from "../../src/lib/finance-access.ts";

const fake = (rpc) => ({ calls: [], rpc(fn, args) { this.calls.push(fn); const r = rpc[fn]; return Promise.resolve(typeof r === "function" ? r(args) : r ?? { data: null, error: null }); } });
const E = "11111111-1111-1111-1111-111111111111", ORG = "22222222-2222-2222-2222-222222222222";

test("planner: read, no production writes; labor/freelancer/none: nothing", async () => {
  assert.deepEqual(await clientFinanceAccess(fake({}), E, "planner", ORG), { read: true, write: false, error: false });
  for (const r of ["labor", "freelancer", null]) assert.deepEqual(await clientFinanceAccess(fake({}), E, r, ORG), { read: false, write: false, error: false });
});
test("production staff who aren't in-house techs: read and write", async () => {
  assert.deepEqual(await clientFinanceAccess(fake({ is_inhouse_tech: { data: false, error: null } }), E, "production", ORG), { read: true, write: true, error: false });
});
test("in-house tech: nothing until the reviewed function exists; then only if authorized, read-only", async () => {
  const missing = fake({ is_inhouse_tech: { data: true, error: null }, sees_client_finance: { data: null, error: { code: "PGRST202", message: "not found" } } });
  assert.deepEqual(await clientFinanceAccess(missing, E, "production", ORG), { read: false, write: false, error: false });
  const authorized = fake({ is_inhouse_tech: { data: true, error: null }, sees_client_finance: { data: true, error: null } });
  assert.deepEqual(await clientFinanceAccess(authorized, E, "production", ORG), { read: true, write: false, error: false });
  const not = fake({ is_inhouse_tech: { data: true, error: null }, sees_client_finance: { data: false, error: null } });
  assert.deepEqual(await clientFinanceAccess(not, E, "production", ORG), { read: false, write: false, error: false });
});
test("fails closed: any lookup error means no access (and is reported)", async () => {
  assert.deepEqual(await clientFinanceAccess(fake({ is_inhouse_tech: { data: null, error: { message: "boom" } } }), E, "production", ORG), { read: false, write: false, error: true });
  assert.deepEqual(await clientFinanceAccess(fake({ is_inhouse_tech: { data: true, error: null }, sees_client_finance: { data: null, error: { code: "57014", message: "timeout" } } }), E, "production", ORG),
    { read: false, write: false, error: true });
  assert.deepEqual(await orgFinanceAccess(fake({ is_inhouse_tech: { data: null, error: { message: "boom" } } }), ORG), { read: false, write: false, error: true });
  assert.deepEqual(await orgFinanceAccess(fake({ is_inhouse_tech: { data: true, error: null } }), ORG), { read: false, write: false, error: false });
  assert.deepEqual(await orgFinanceAccess(fake({ is_inhouse_tech: { data: false, error: null } }), ORG), { read: true, write: true, error: false });
});
test("wiring: money page 404s without read (direct URLs), its forms need write, and every finance action checks on the server", () => {
  const money = readFileSync("src/app/events/[id]/money/page.tsx", "utf8");
  assert.match(money, /if \(!access\.read\) notFound\(\);/);
  assert.match(money, /const prod = role === "production" && access\.write;/);
  const ma = readFileSync("src/app/events/[id]/money/actions.ts", "utf8");
  assert.equal((ma.match(/await denied\(sb, f\);/g) ?? []).length, 3, "saveQuote, saveInvoice, invoiceStatus");
  const ea = readFileSync("src/app/events/[id]/actions.ts", "utf8");
  for (const fn of ["proposeChange", "addChangePosition"]) assert.match(ea, new RegExp(`export async function ${fn}\\(f: FormData\\) \\{\\n  const sb = await createClient\\(\\);\\n  const why = await financeWriteDenied`));
});
test("wiring: show page, billing and quote requests", () => {
  const pg = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(pg, /fin\.read \? sb\.from\("quotes"\)/, "no quotes query without read");
  assert.match(pg, /\{fin\.read && \(\n\s+<section className="box">\n\s+<div className="bh"><h2>Quote<\/h2>/);
  assert.match(pg, /\{fin\.read && <Changes /); assert.match(pg, /const totals = fin\.read \?/);
  const ch = readFileSync("src/app/events/[id]/Changes.tsx", "utf8");
  assert.match(ch, /if \(role === "production-readonly"\) role = "viewer";/);
  const bill = readFileSync("src/lib/invoice-hub-data.ts", "utf8");
  assert.match(bill, /!r\.events\?\.production_org \|\| !hidden\.has\(r\.events\.production_org\)/, "dual-role people keep their other invoices");
  const rq = readFileSync("src/app/requests/page.tsx", "utf8"), ra = readFileSync("src/app/requests/actions.ts", "utf8");
  assert.match(rq, /data-testid="requests-restricted"/); assert.match(ra, /orgFinanceAccess\(sb, \(qr as/);
});
