// The shared Invoices page: status wording, filters, months, numbers, CSV, and the real pages for each workstation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { byMonth, dayOf, numbers, pick, shortMoney, stateOf, toCsv } from "../../src/lib/invoice-hub.ts";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const T = "2027-01-01";
const inv = (o = {}) => ({ id: "1", source: "doc", dir: "in", number: "INV-1", who: "Summit Ridge", what: "Expo", total: 100, owed: 100, status: "sent", due: null, issued: "2026-12-20", paid: null, open: "/x", pdf: "/x", ...o });
const paid = (who, total, issued, on, o = {}) => inv({ who, total, issued, paid: on, status: "paid", ...o });

test("status in plain words; late by due day, or after 30 days with no due date", () => {
  assert.deepEqual(stateOf(inv({ due: "2026-12-28" }), T), { text: "4 days late", tone: "late", late: true });
  assert.equal(stateOf(inv({ due: "2026-12-31" }), T).text, "1 day late");
  assert.deepEqual(stateOf(inv({ due: T }), T), { text: "Due today", tone: "due", late: false });
  assert.equal(stateOf(inv({ due: "2027-01-10" }), T).text, "Due Jan 10");
  assert.equal(stateOf(inv(), T).text, "Sent Dec 20");
  assert.deepEqual(stateOf(inv({ issued: "2026-11-01" }), T), { text: "Unpaid for 61 days", tone: "late", late: true });
  assert.equal(stateOf(inv({ status: "paid", paid: "2026-12-22", due: "2026-12-01" }), T).text, "Paid Dec 22");
  assert.equal(stateOf(inv({ status: "draft", due: "2026-12-01" }), T).late, false);
  assert.equal(dayOf("2027-01-01T03:00:00Z"), "2026-12-31", "US Eastern day");
});
test("filters: open, late, paid, all and search; late ones come first; drafts and void only under All", () => {
  const l = [inv({ id: "a", due: "2027-02-01" }), inv({ id: "b", due: "2026-12-01" }), inv({ id: "c", status: "paid", paid: "2026-12-20" }), inv({ id: "d", status: "draft" }), inv({ id: "e", status: "void", who: "Northlight" })];
  const ids = (s, q = "") => pick(l, s, q, T).map((i) => i.id);
  assert.deepEqual(ids("open"), ["b", "a"]); assert.deepEqual(ids("late"), ["b"]); assert.deepEqual(ids("paid"), ["c"]); assert.equal(ids("all").length, 5);
  assert.deepEqual(ids("all", "northl"), ["e"]);
});
test("months: 12 calendar months ending now, money counted when paid", () => {
  const m = byMonth([paid("A", 10.1, "2026-11-01", "2026-12-31"), paid("A", 20.2, "2026-11-01", "2026-12-01"), paid("A", 5, "2026-01-01", "2026-01-31"), inv({ total: 999 })], T);
  assert.equal(m.length, 12); assert.equal(m[0].key, "2026-02"); assert.equal(m[11].key, "2027-01");
  assert.equal(m[10].total, 30.3); assert.equal(m[11].total, 0); assert.equal(m.reduce((a, x) => a + x.total, 0), 30.3, "older than 12 months is left out");
  assert.deepEqual([950, 16400, 21000, 999600].map(shortMoney), ["$950", "$16.4k", "$21k", "$1M"]);
});
test("numbers: totals, days to pay, clients, and ages that add up to what's owed (deposits taken off)", () => {
  const x = numbers([paid("A", 300, "2026-12-01", "2026-12-11"), paid("A", 100, "2026-12-01", "2026-12-21"), paid("B", 50, "2026-12-10", "2026-12-10"), inv({ total: 1000, owed: 600, due: "2027-01-10" }), inv({ owed: 40, due: "2026-12-20" }),
    inv({ owed: 7, due: "2026-10-01" }), inv({ owed: 3 }), inv({ status: "void", total: 5000 }), inv({ status: "draft", total: 5000 })], T);
  assert.equal(x.paid, 450); assert.equal(x.owed, 650); assert.equal(x.billed, 450 + 1000 + 300); assert.equal(x.days, 10);
  assert.deepEqual(x.people.map((p) => [p.name, p.total, p.count, p.days]), [["A", 400, 2, 15], ["B", 50, 1, 0]]);
  assert.deepEqual(x.ages.map((b) => b.total), [600, 3, 40, 7]);
});
test("CSV: every invoice; text that looks like a formula is made plain; quotes escaped", () => {
  const c = toCsv([inv({ who: '=HYPERLINK("x")', what: 'The "Big" Show' })], T);
  assert.match(c, /^"Number","Direction"/); assert.match(c, /"'=HYPERLINK\(""x""\)"/); assert.match(c, /"The ""Big"" Show"/);
});

let render, Billing, Numbers, Mine, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: Billing } = await import("../../src/app/billing/page.tsx")); ({ default: Numbers } = await import("../../src/app/billing/numbers/page.tsx")); ({ default: Mine } = await import("../../src/app/invoices/page.tsx"));
} catch (e) { loadError = e; }
if (loadError && process.env.CI) throw loadError;
const skip = loadError ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
const ok = (data) => ({ data, error: null }), bad = { data: null, error: { message: "permission denied" } };
const who = (kind, role = "admin") => ({ memberships: [{ org_id: kind, role, orgs: { id: kind, name: `${kind} co`, kind } }], isFreelancer: false });
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function page(Page, fx, over, sp = {}) {
  globalThis.__TEST_SESSION__ = { supabase: fakeSupabase(fx), user: { id: "u1", email: "a@example.com" }, profile: { id: "u1", full_name: "Dana Park" }, membershipsError: false, freelancerOf: [], ...over };
  return render(await Page({ searchParams: Promise.resolve(sp) }));
}
const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
const client = { id: "c1", number: "INV-2218", kind: "final", total: 8750, status: "sent", due_date: ago(5).slice(0, 10), sent_at: ago(35), created_at: ago(35), paid_at: null, paid_note: null, event_id: "e1", events: { name: "Spring Kickoff", production_org: "production", planner_org: "planner" } };
const crew = { id: "w1", number: "CI-118", user_id: "s1", lines: [{ label: "A2, Winter Expo", qty: 10, rate: 70 }], total: 700, notes: "Net 15", status: "sent", paid_note: null, created_at: ago(2), paid_at: null };
const labor = { id: "l1", number: "LI-304", event_id: "e1", total: 5400, status: "sent", notes: null, due_date: null, created_at: ago(3), paid_note: null, paid_at: null, lines: [{ label: "Stagehand", qty: 10, rate: 540, amount: 5400 }], labor_org: "labor", production_org: "production", events: { name: "Fall Mixer" } };
const orgs = ok([{ id: "planner", name: "Harbor & Pine" }, { id: "production", name: "Brightline" }, { id: "labor", name: "Coastline" }]);

test("Labor provider: clients coming in, crew going out, what to bill next, bill rates kept", { skip }, async () => {
  const fx = { tables: { labor_invoices: ok([labor]), crew_invoices: ok([crew]), orgs }, rpc: { crew_invoice_senders: ok([{ user_id: "s1", full_name: "Sam Ortiz" }]), action_items: ok([{ kind: "labor_bill", event_name: "Harbor Summit", link: "/events/e9/bill" }]),
    client_docs_list: ok([{ id: "d1", kind: "invoice", number: "INV-1001", status: "sent", client_name: "Summit Ridge", event: "Expo", issued: "2026-12-20", due_date: "2099-01-10", total: 1000, balance: 400 }, { id: "d2", kind: "quote", number: "Q-1001", status: "sent", client_name: "Quote Only", total: 9, balance: 9 }]) } };
  const h = await page(Billing, fx, who("labor")); const t = text(h);
  assert.match(t, /Coming in \$5,800\.00/); assert.match(t, /Going out \$700\.00/); assert.match(t, /Harbor Summit is ready to bill/); assert.match(h, /href="\/events\/e9\/bill"/);
  assert.match(t, /Brightline/); assert.match(t, /Summit Ridge/); assert.doesNotMatch(t, /Quote Only|Sam Ortiz/); assert.match(h, /data-testid="void-labor-invoice"/); assert.match(h, /data-testid="bill-rates"/);
  const out = await page(Billing, fx, who("labor"), { tab: "out" });
  assert.match(text(out), /Sam Ortiz/); assert.match(out, /data-testid="mark-crew-paid"/); assert.match(text(out), /Note: Net 15/);
  const member = await page(Billing, fx, who("labor", "member"), { tab: "out" });
  assert.match(text(member), /Sam Ortiz/); assert.doesNotMatch(member, /data-testid="mark-crew-paid"|void-labor-invoice|client-docs-link/, "only company admins record payments and write client invoices");
});
test("Production: planner invoices in, labor company and crew invoices out; in-house technicians never see client invoices", { skip }, async () => {
  const fx = { tables: { invoices: ok([client]), labor_invoices: ok([labor]), crew_invoices: ok([crew]), orgs, quotes: ok([{ event_id: "e1", amount: 24600, events: { name: "Spring Kickoff", start_date: "2026-12-01", end_date: "2026-12-01", production_org: "production" } }]) },
    rpc: { handles_crew: ok(true), is_labor_coordinator: ok(true), is_inhouse_tech: ok(false) } };
  const t = text(await page(Billing, fx, who("production")));
  assert.match(t, /Coming in \$8,750\.00 1 open, 1 late/); assert.match(t, /Going out \$6,100\.00/); assert.match(t, /Harbor & Pine/); assert.match(t, /[456] days late/); assert.match(t, /Spring Kickoff isn’t fully billed/);
  assert.match(await page(Billing, fx, who("production"), { tab: "out" }), /data-testid="pay-labor-invoice"/);
  const tech = text(await page(Billing, { ...fx, rpc: { ...fx.rpc, is_inhouse_tech: ok(true), is_labor_coordinator: ok(false), handles_crew: ok(false) } }, who("production"), { show: "all" }));
  assert.doesNotMatch(tech, /8,750|Spring Kickoff|Harbor & Pine/);
});
test("Planner: one total owed, how to pay, no New button, nothing to record", { skip }, async () => {
  const h = await page(Billing, { tables: { invoices: ok([client]), orgs } }, who("planner")); const t = text(h);
  assert.match(t, /You owe \$8,750\.00/); assert.match(t, /Brightline/); assert.match(t, /How to pay/); assert.doesNotMatch(h, /data-testid="(hub-new|hub-record|hub-tab-in|client-docs-link)"/);
});
test("Freelancer: owed total and void; no company controls", { skip }, async () => {
  const h = await page(Mine, { tables: { crew_invoices: ok([{ ...crew, orgs: { name: "Coastline" } }]) } }, { memberships: [], isFreelancer: true }); const t = text(h);
  assert.match(t, /You’re owed \$700\.00/); assert.match(t, /Coastline/); assert.match(h, /data-testid="void-invoice"/); assert.doesNotMatch(h, /mark-crew-paid|pay-labor-invoice/);
});
test("a failed load is '—' and an error, never $0 or a chart; numbers refuse to show wrong totals", { skip }, async () => {
  const fx = { tables: { labor_invoices: ok([labor]), crew_invoices: bad, orgs } };
  const h = await page(Billing, fx, who("labor"), { tab: "out" }); const t = text(h);
  assert.match(t, /Going out —/); assert.match(t, /Couldn't load crew invoices/); assert.doesNotMatch(h, /data-testid="(month-chart|hub-empty)"/);
  const n = await page(Numbers, fx, who("labor")); assert.match(text(n), /Couldn't load crew invoices, so the totals would be wrong/); assert.doesNotMatch(n, /data-testid="numbers"/);
  const good = text(await page(Numbers, { tables: { labor_invoices: ok([{ ...labor, status: "paid", paid_at: ago(1) }]), crew_invoices: ok([{ ...crew, status: "paid", paid_at: ago(1) }]), orgs } }, who("labor")));
  assert.match(good, /Paid to you \$5,400\.00/); assert.match(good, /Left after paying crew \$4,700\.00/);
});
test("access stays with the database; styles use theme tokens", () => {
  const d = readFileSync("src/lib/invoice-hub-data.ts", "utf8");
  assert.doesNotMatch(d, /service_role|SERVICE_ROLE|createAdmin/);
  for (const f of ["src/app/billing/page.tsx", "src/app/billing/numbers/page.tsx", "src/app/billing/numbers/export/route.ts"]) assert.match(readFileSync(f, "utf8"), /await denyInhouseTech\(s\);/, f);
  assert.doesNotMatch(readFileSync("src/app/invoices/hub/hub.css", "utf8"), /#[0-9a-f]{3,6}\b/i);
});
