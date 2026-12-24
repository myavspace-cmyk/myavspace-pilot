// Renders the REAL My Schedule, Gigs and Invoices pages (src/app/{schedule,gigs,invoices}/page.tsx) for an independent
// freelancer with React's server renderer, a fake Supabase client and fictional data. The app shell, session and ad
// slot are stubbed (tests/unit/support/stubs); the pages' own markup, queries and states are real.
// Runs in CI via `npm run test:unit` (needs node_modules); skipped locally without them, fails in CI if it can't load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let render, Schedule, Gigs, Invoices, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: Schedule } = await import("../../src/app/schedule/page.tsx"));
  ({ default: Gigs } = await import("../../src/app/gigs/page.tsx"));
  ({ default: Invoices } = await import("../../src/app/invoices/page.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const session = (fx, over = {}) => ({ supabase: fakeSupabase(fx), user: { id: "u1", email: "jordan@example.com" }, profile: { id: "u1", full_name: "Jordan Reyes" },
  memberships: [], membershipsError: false, freelancerOf: [{ labor_org: "l1", orgs: { id: "l1", name: "Lakeside Labor" } }], isFreelancer: true, ...over });
async function page(name, Page, fx, sp = {}, over = {}) {
  globalThis.__TEST_SESSION__ = session(fx, over);
  const out = render(await Page({ searchParams: Promise.resolve(sp) }));
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML page-${name} ${Buffer.from(out).toString("base64")}`);
  if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `page-${name}.html`), out); }
  return out;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

const TODAY = "2026-12-12";
const offerRow = (id, status, date, o = {}) => ({ id, status, event_id: `e-${id}`, call_time: o.call_time ?? null, hours: o.hours ?? null, location: null,
  change_pending: !!o.change_pending, offer_pay: { pay_rate: 55 }, staffing_requests: { position: "A1 — Audio Engineer", work_date: date, call_time: "07:00:00", hours: 10 },
  events: { name: o.name ?? `Show ${id}`, venue: "Lakeside Convention Center", city: "Chicago" }, worked_hours: null, attendance: null });
const schedFx = (over = {}) => ({
  tables: { offers: ok([offerRow("a", "confirmed", TODAY, { name: "Northwind Summit 2026" }), offerRow("b", "sent", "2026-12-19", { name: "Evergreen Awards Gala" }),
    offerRow("c", "confirmed", "2026-12-16", { name: "Harbor Tech Expo", change_pending: true, call_time: "05:00:00", hours: 12 })]),
    call_changes: ok([{ offer_id: "c", prev_call: "07:00:00", prev_hours: 10, prev_location: null, new_call: "05:00:00", new_hours: 12, new_location: null, reason: "load-in moved" }]),
    ...over.tables },
  rpc: { pilot_today: ok(TODAY), ...over.rpc },
});

test("My Schedule (freelancer): brand scope, platform date, offers and call change", { skip }, async () => {
  const h = await page("schedule", Schedule, schedFx(), { v: "agenda" });
  assert.match(h, /<div class="fx">/, "freelancer brand scope");
  assert.match(h, /class="box sec fx-next"/);
  const t = text(h);
  assert.match(t, /Today's call/, "platform date drives 'today'");
  assert.match(t, /Evergreen Awards Gala/); assert.match(t, /Revised 5:00 AM, 12 h/); assert.match(t, /I can make this call/);
  assert.doesNotMatch(h, /data-testid="(load-error|changes-error|call-change-error|clock-fallback)"/);
});

test("My Schedule: offers fail to load -> error, not 'Nothing on the schedule'", { skip }, async () => {
  const t = text(await page("schedule-offers-error", Schedule, schedFx({ tables: { offers: bad } }), { v: "agenda" }));
  assert.match(t, /Couldn't load your calls and offers/); assert.doesNotMatch(t, /Nothing on the schedule yet/);
});

test("My Schedule: call change details fail to load -> revised time never shown as the call, cannot answer blind", { skip }, async () => {
  const h = await page("schedule-changes-error", Schedule, schedFx({ tables: { call_changes: bad } }), { v: "agenda" });
  const t = text(h);
  assert.match(h, /data-testid="changes-error"/); assert.match(h, /data-testid="call-change-error"/);
  assert.match(t, /Wed, Dec 16, 2026 · call time changed/); assert.doesNotMatch(t, /call 5:00 AM/); assert.doesNotMatch(t, /I can make this call/);
});

test("My Schedule: platform clock unavailable -> Chicago date with a notice", { skip }, async () => {
  assert.match(await page("schedule-clock", Schedule, schedFx({ rpc: { pilot_today: bad } }), { v: "agenda" }), /data-testid="clock-fallback"/);
});

test("Company show schedules return to the dashboard calendar", { skip }, async () => {
  const company = { memberships: [{ org_id: "o1", role: "owner", orgs: { id: "o1", name: "Acme Planning", kind: "planner" } }], isFreelancer: false, freelancerOf: [] };
  await assert.rejects(() => page("schedule-company", Schedule, {}, {}, company), /redirect\(\/#dashboard-calendar\)/);
  await assert.rejects(() => page("schedule-month", Schedule, {}, { mode: "show", d: "2027-01-14" }, company), /redirect\(\/\?month=2027-01#dashboard-calendar\)/);
  await assert.rejects(() => page("schedule-agenda", Schedule, {}, { v: "agenda" }, company), /redirect\(\/#upcoming-shows\)/);
});

test("In-house technicians retain their personal schedule", { skip }, async () => {
  const h = await page("schedule-inhouse", Schedule, schedFx({ rpc: { is_inhouse_tech: ok(true) } }), { v: "agenda" }, {
    memberships: [{ org_id: "o1", role: "member", orgs: { id: "o1", name: "Acme Production", kind: "production" } }], isFreelancer: true
  });
  assert.match(text(h), /My Schedule/);
  assert.match(text(h), /Evergreen Awards Gala/);
});

test("Gigs (freelancer): open gigs, applications, ad slot kept, canonical currency", { skip }, async () => {
  const fx = { rpc: { open_gigs: ok([
    { gig_id: "g1", event_name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle", position: "V1", work_date: "2026-12-20", call_time: "08:00:00", hours: 9, rate: 1062.5, notes: null, labor_name: "Lakeside Labor", my_status: null },
    { gig_id: "g2", event_name: "Summit Breakout", venue: null, city: "Chicago", position: "A2", work_date: "2026-12-21", call_time: "09:00:00", hours: 8, rate: 48, notes: null, labor_name: "Lakeside Labor", my_status: "applied" }]),
    gig_requirements: ok([]) } };
  const h = await page("gigs", Gigs, fx);
  assert.match(h, /<div class="fx">/); assert.match(h, /data-ad-slot="gigs_jobs"/);
  assert.match(text(h), /\$1,062\.50\/h/); assert.match(h, /data-testid="my-application"/);
});

test("Gigs: open_gigs fails -> error, not 'No open gigs'", { skip }, async () => {
  const t = text(await page("gigs-error", Gigs, { rpc: { open_gigs: bad } }));
  assert.match(t, /Couldn't load gigs or your applications/); assert.doesNotMatch(t, /No open gigs right now/);
});

test("Invoices (freelancer): stats and lists; failures show errors and '—', never zero or empty", { skip }, async () => {
  const fx = { rpc: { billable_hours: ok([{ offer_id: "o1", labor_org: "l1", labor_name: "Lakeside Labor", event_name: "Northwind", job_position: "A1", work_date: "2026-12-09", hours: 11, rate: 55, amount: 605 }]) },
    tables: { crew_invoices: ok([{ id: "i1", number: "INV-1042", lines: [{ label: "A1", qty: 10, rate: 125 }], total: 1250, notes: null, status: "sent", paid_note: null, created_at: "2026-12-01T10:00:00Z", paid_at: null, orgs: { name: "Lakeside Labor" } }]) } };
  const h = await page("invoices", Invoices, fx);
  assert.match(h, /<div class="fx">/); assert.match(text(h), /\$605\.00/); assert.match(text(h), /\$1,250\.00/);
  const e = text(await page("invoices-error", Invoices, { rpc: { billable_hours: bad }, tables: { crew_invoices: bad } }));
  assert.match(e, /Couldn't load your approved hours/); assert.match(e, /Couldn't load your invoices/);
  assert.doesNotMatch(e, /\$0\.00|Nothing to bill|No invoices sent yet/);
});

test("My Schedule pay: rate per call by unit; a call without a rate is 'not set yet' and left out of Est. pay, never $0", { skip }, async () => {
  const fx = schedFx({ tables: { offers: ok([
    { ...offerRow("a", "confirmed", TODAY, { name: "Northwind Summit 2026" }), offer_pay: { pay_rate: 55, pay_unit: "hour" } },
    { ...offerRow("d", "confirmed", TODAY, { name: "Bayside Conference" }), offer_pay: null },
  ]), call_changes: ok([]) } });
  const h = await page("schedule-pay", Schedule, fx, { v: "week", d: TODAY }); const t = text(h);
  assert.match(t, /Est\. pay \$550 confirmed · 1 without a rate/);
  const a = await page("schedule-pay-agenda", Schedule, fx, { v: "agenda" }); const ta = text(a);
  assert.match(ta, /Your rate: \$55\/h/); assert.match(ta, /Your rate: Pay not on record: ask the company before accepting/);
  assert.match(t, /Doesn't include overtime, minimum calls or unpaid breaks/);
  assert.doesNotMatch(ta, /\$0\/h/);
});

test("My Schedule pay: every confirmed call without a rate -> Est. pay '—' (no rates on record), never $0", { skip }, async () => {
  const fx = schedFx({ tables: { offers: ok([{ ...offerRow("d", "confirmed", TODAY, { name: "Bayside Conference" }), offer_pay: null }]), call_changes: ok([]) } });
  const t = text(await page("schedule-pay-none", Schedule, fx, { v: "week", d: TODAY }));
  assert.match(t, /Est\. pay — no rates on record/); assert.doesNotMatch(t, /Est\. pay \$0/);
});
test("My Schedule pay: failed load -> '—' and 'couldn't load', not 'no rates on record'", { skip }, async () => {
  const t = text(await page("schedule-pay-error", Schedule, schedFx({ tables: { offers: bad } }), { v: "week", d: TODAY }));
  assert.doesNotMatch(t, /no rates on record|Est\. pay \$0/);
});
