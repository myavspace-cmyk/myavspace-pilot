// Renders the REAL FreelancerHome React component (src/app/FreelancerHome.tsx) with React's server renderer and a
// fake Supabase client holding fictional, authorized-shape data. No network, no accounts, no Next.js build.
// Covers normal data, every load error, a pending call change with and without its details, the platform-clock
// fallback, empty states and very long text. Needs node_modules (React, TypeScript): it runs in CI via
// `npm run test:unit`; without node_modules it is skipped locally and FAILS in CI.
// Set RENDER_OUT=<dir> to write the rendered HTML (used for screenshots with the real stylesheets).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let React, render, FreelancerHome, loadError = null;
try {
  React = await import("react");
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: FreelancerHome } = await import("../../src/app/FreelancerHome.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const TODAY = "2026-12-12";
const ev = (name, venue = "Lakeside Convention Center", city = "Chicago") => ({ name, venue, city });
const req = (position, work_date, call_time, hours) => ({ position, work_date, call_time, hours });
const offer = (id, status, date, o = {}) => ({ id, status, event_id: `e-${id}`, call_time: null, hours: null, location: null, change_pending: false,
  staffing_requests: req(o.position ?? "A1 — Audio Engineer", date, o.call ?? "07:00:00", o.hours ?? 10), events: ev(o.name ?? `Show ${id}`), worked_hours: null, ...o.extra });
const PRO = { positions: [{ position_id: "p1" }], availability: { dates: [{ d: "2026-12-24", kind: "unavailable" }, { d: "2026-12-28", kind: "limited" }, { d: "2026-12-29", kind: "available" }] },
  completion: { pct: 72, items: [{ key: "portfolio", done: false }, { key: "availability", done: false }, { key: "photo", done: true }] } };
const QUIZ = [{ position_id: "p1", acronym: "A1", questions: 20, passed_at: null, next_try: null, last_at: null, evaluated_at: null }];
const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };

function fixture(over = {}) {
  return {
    tables: {
      offers: ok([
        offer("today", "confirmed", TODAY, { name: "Northwind Summit 2026 — General Session", call: "06:00:00" }),
        offer("later", "confirmed", "2026-12-16", { name: "Harbor Tech Expo" }),
        offer("past-offer", "sent", "2026-12-10", { name: "Riverside Launch" }),
        offer("new-offer", "sent", "2026-12-19", { name: "Evergreen Awards Gala", position: "V1 — Video Engineer" }),
        offer("worked", "confirmed", "2026-12-09", { name: "Bayside Conference", extra: { worked_hours: { hours: 11, status: "submitted" } } }),
      ]),
      call_changes: ok([]),
      crew_invoices: ok([{ id: "i1", number: "INV-1042", total: 1250, status: "paid", created_at: "2026-12-01T10:00:00Z", paid_at: "2026-12-10T10:00:00Z" },
        { id: "i2", number: "INV-1047", total: 880.5, status: "sent", created_at: "2026-12-11T10:00:00Z", paid_at: null }]),
      gig_applications: ok([{ gig_id: "g1", status: "applied", created_at: "2026-12-05T00:00:00Z", gigs: { events: { name: "Summit Breakout" }, staffing_requests: { position: "A2", work_date: "2026-12-20" } } }]),
      ...over.tables,
    },
    rpc: { pro_my_slug: ok("jordan-reyes"), pro_profile: ok(PRO), quiz_overview: ok(QUIZ), ...over.rpc },
  };
}
const PROPS = { userId: "u1", todo: [{ kind: "task", title: "Confirm your travel", event_name: "Northwind Summit 2026", link: "/events/e1", due: "2026-12-15" }],
  todoError: false, events: [{ id: "e1", name: "Northwind Summit 2026", venue: "Lakeside Convention Center", city: "Chicago", start_date: "2026-12-16", end_date: "2026-12-17", status: "confirmed" }],
  eventsError: false, today: TODAY, unread: 5 };

async function html(name, fx, props = {}) {
  const el = await FreelancerHome({ ...PROPS, sb: fakeSupabase(fx), ...props });
  const out = render(el);
  // In CI the rendered HTML (fictional data only) is printed so it can be screenshotted with the real stylesheets.
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML ${name} ${Buffer.from(out).toString("base64")}`);
  if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `${name}.html`), out); }
  return out;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const section = (h, id) => { const m = new RegExp(`data-testid="${id}"[\\s\\S]*?</section>`).exec(h); return m ? text(m[0]) : ""; };

test("normal data: today's call, offers (including past-dated), currency, calendar, links", { skip }, async () => {
  const h = await html("normal", fixture());
  const next = section(h, "next-call");
  assert.match(next, /Today's call/); assert.match(next, /Today/); assert.match(next, /6:00 AM/); assert.match(next, /Northwind Summit 2026 — General Session/);
  const offers = section(h, "pending-offers");
  assert.match(offers, /Riverside Launch .*Offer · date passed/, "a past-dated offer is still listed and flagged");
  assert.match(offers, /Evergreen Awards Gala/);
  assert.equal((h.match(/data-testid="offer-row"/g) ?? []).length, 2);
  assert.match(section(h, "invoice-status"), /\$1,250\.00/, "canonical currency format");
  assert.match(section(h, "invoice-status"), /\$880\.50/);
  assert.match(section(h, "hours-awaiting"), /Bayside Conference .*11 h submitted/);
  assert.match(text(h), /Today's call Today/, "glance tile");
  assert.match(h, /class="fh-limited"[^>]*>28/, "limited day marked");
  assert.match(text(h), /Limited/, "limited in legend");
  assert.equal((h.match(/aria-current="date"/g) ?? []).length, 2, "today marked in both calendar copies");
  assert.match(h, /data-testid="mini-calendar"/); assert.match(h, /data-testid="mini-calendar-mobile"/);
  assert.equal(new Set([...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])).size, [...h.matchAll(/ id="([^"]+)"/g)].length, "element ids are unique");
  assert.ok(h.indexOf('data-testid="mini-calendar-mobile"') > h.indexOf('data-testid="pending-offers"') && h.indexOf('data-testid="mini-calendar-mobile"') < h.indexOf('data-testid="home-actions"'),
    "phone calendar sits right after the booking offers");
  assert.doesNotMatch(h, /data-testid="load-error"|availability-error|clock-fallback/);
  for (const a of h.match(/<a [^>]*>/g)) assert.match(a, /href="\/[^"]*"/, `every link has an in-app href: ${a}`);
  assert.match(h, /<nav class="fh-glance" aria-label="At a glance"/);
  assert.match(h, /<aside class="fh-side" aria-label="Calendar, profile and verification"/);
});

test("pending call change with details: the agreed call is shown, the proposal is labelled as proposed", { skip }, async () => {
  const fx = fixture({ tables: {
    offers: ok([offer("chg", "confirmed", "2026-12-14", { name: "Harbor Tech Expo", extra: { change_pending: true, call_time: "05:00:00", hours: 12 } })]),
    call_changes: ok([{ offer_id: "chg", prev_call: "07:00:00", prev_hours: 10, prev_location: "Hall A", new_call: "05:00:00", new_hours: 12, new_location: "Hall C", reason: "load-in moved" }]) } });
  const next = section(await html("change", fx), "next-call");
  assert.match(next, /call 7:00 AM · 10 h/); assert.match(next, /proposed 5:00 AM, 12 h, Hall C \(load-in moved\)/);
});

test("pending call change whose details fail to load: never shows the revision as the call", { skip }, async () => {
  const fx = fixture({ tables: {
    offers: ok([offer("chg", "confirmed", "2026-12-14", { name: "Harbor Tech Expo", extra: { change_pending: true, call_time: "05:00:00", hours: 12 } })]),
    call_changes: bad } });
  const next = section(await html("change-error", fx), "next-call");
  assert.match(next, /call time changed, see Schedule/); assert.doesNotMatch(next, /5:00 AM|12 h/);
  assert.match(next, /details couldn't be loaded/);
});

test("every query failing: error states everywhere, never empty states; glance shows —", { skip }, async () => {
  const fx = { tables: { offers: bad, call_changes: bad, crew_invoices: bad, gig_applications: bad }, rpc: { pro_my_slug: bad, quiz_overview: bad } };
  const h = await html("errors", fx, { todoError: true, eventsError: true, unread: null });
  for (const id of ["next-call", "pending-offers", "home-actions", "hours-awaiting", "invoice-status", "gig-applications", "upcoming-shows", "profile-progress", "quiz-links"])
    assert.match(section(h, id), /Couldn't load/, `${id} shows an error`);
  assert.match(h, /data-testid="availability-error-side"/); assert.match(h, /data-testid="availability-error-main"/);
  assert.doesNotMatch(text(h), /No offers waiting|No confirmed calls|No invoices yet|Nothing waiting on you/);
  assert.equal((text(h).match(/ — /g) ?? []).length >= 3, true);
});

test("short offers load (API row cap): counts hidden and stated, never an undercount", { skip }, async () => {
  const base = fixture();
  const fx = { ...base, tables: { ...base.tables, offers: { ...base.tables.offers, count: 5000 } } };
  const h = await html("offers-short", fx);
  assert.match(h, /data-testid="offers-short"/);
  assert.match(text(/data-testid="glance-offers"[\s\S]*?<\/a>/.exec(h)?.[0] ?? ""), /—/);
  assert.match(section(h, "pending-offers"), /Couldn't load/);
});
test("platform clock fallback is stated", { skip }, async () => {
  assert.match(await html("clock-fallback", fixture(), { todayFallback: true }), /data-testid="clock-fallback-side"/);
});

test("empty account: actionable empty states", { skip }, async () => {
  const fx = fixture({ tables: { offers: ok([]), crew_invoices: ok([]), gig_applications: ok([]) }, rpc: { pro_profile: ok({ ...PRO, positions: [] }), quiz_overview: ok([]) } });
  const h = await html("empty", fx, { todo: [], events: [] });
  assert.match(section(h, "next-call"), /No confirmed calls coming up/);
  assert.match(section(h, "pending-offers"), /No offers waiting\. Browse open gigs or update your availability/);
  assert.match(text(h), /Next call None/);
});

test("very long names render (layout checked in screenshots)", { skip }, async () => {
  const long = "International Broadcast Technology and Live Production Conference ".repeat(3).trim();
  const fx = fixture({ tables: { offers: ok([offer("long", "confirmed", TODAY, { name: long, position: "A1 — Audio Engineer, Front of House and Monitors (Lead)" })]) } });
  assert.ok((await html("long-text", fx)).includes(long));
});

test("pay transparency: offers and the next call show the rate and an estimate; a missing rate is stated, never $0", { skip }, async () => {
  process.env.MAVS_FEATURES = "pay_transparency";
  const h = await html("home-pay", fixture({ tables: { offers: ok([
    offer("today", "confirmed", TODAY, { name: "Northwind Summit 2026", call: "06:00:00", extra: { offer_pay: { pay_rate: "55.00", pay_unit: "hour" } } }),
    offer("paid-offer", "sent", "2026-12-19", { name: "Evergreen Awards Gala", extra: { offer_pay: { pay_rate: 400, pay_unit: "day" } } }),
    offer("no-rate", "sent", "2026-12-20", { name: "Riverside Launch", extra: { offer_pay: null } }),
  ]) } }));
  const offers = section(h, "home-offers") || text(h);
  assert.match(text(h), /\$55\/h · about \$550 for this call \(estimate\)/, "next call: rate x 10 h");
  assert.match(offers, /\$400\/day · about \$400 for this call \(estimate\)/);
  assert.match(offers, /Pay not on record: ask the company before accepting/);
  assert.match(text(h), /Doesn't include overtime, minimum calls or unpaid breaks/, "estimate caveat is visible");
  assert.doesNotMatch(text(h), /\$0\/h|\$0 for this call/);
});

test("pay: a failed offers lookup shows the load error, never a missing-rate message", { skip }, async () => {
  const t = text(await html("home-pay-error", fixture({ tables: { offers: bad } })));
  assert.match(t, /Couldn't load your booking offers/); assert.doesNotMatch(t, /Pay not on record|\$0/);
});

test("pay display ships disabled: without the switch the home shows no pay lines", { skip }, async () => {
  delete process.env.MAVS_FEATURES;
  const h = await html("home-pay-off", fixture({ tables: { offers: ok([offer("paid-offer", "sent", "2026-12-19", { extra: { offer_pay: { pay_rate: 55, pay_unit: "hour" } } })]) } }));
  assert.doesNotMatch(h, /data-testid="(pay-line|pay-missing|estimate-note)"/);
});
