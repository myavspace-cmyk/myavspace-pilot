// Phase 3: renders the REAL Notifications, Messages, History, Bulletin, Tasks, Classes, Jobs, Help, Support and Settings
// pages with React's server renderer, a fake Supabase client and fictional data. Shell, session and ad slot are stubbed
// (tests/unit/support/stubs; the Shell stub mirrors the real <main className="fx"> scope); the pages are real.
// Runs in CI via `npm run test:unit`; skipped locally without node_modules, fails in CI if it can't load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const P = {};
let render, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  for (const [k, f] of Object.entries({ notifications: "notifications/page.tsx", messages: "messages/page.tsx", message: "messages/[id]/page.tsx",
    history: "history/page.tsx", bulletin: "bulletin/page.tsx", tasks: "tasks/page.tsx", classes: "classes/page.tsx", jobs: "jobs/page.tsx",
    help: "help/page.tsx", support: "support/page.tsx", settings: "settings/page.tsx" }))
    P[k] = (await import(`../../src/app/${f}`)).default;
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const TODAY = "2026-12-12";
const FREE = { memberships: [], isFreelancer: true, freelancerOf: [{ labor_org: "l1", orgs: { id: "l1", name: "Lakeside Labor" } }] };
const COMPANY = { memberships: [{ org_id: "l1", role: "admin", orgs: { id: "l1", name: "Lakeside Labor", kind: "labor" } }], isFreelancer: false, freelancerOf: [] };
async function page(name, Page, fx, { sp = {}, params, who = FREE } = {}) {
  globalThis.__TEST_SESSION__ = { supabase: fakeSupabase(fx), user: { id: "u1", email: "jordan@example.com" }, profile: { id: "u1", full_name: "Jordan Reyes" },
    membershipsError: false, ...who };
  const out = render(await Page({ searchParams: Promise.resolve(sp), params: Promise.resolve(params ?? {}) }));
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML page-${name} ${Buffer.from(out).toString("base64")}`);
  if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `page-${name}.html`), out); }
  return out;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const FX = /<main[^>]*class="fx"/;
const uniqIds = (h) => { const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "ids are unique"); };

// ---------- Notifications ----------
const notifFx = (o = {}) => ({
  tables: { notifications: ok([{ id: "n1", kind: "offer", title: "New booking offer: Evergreen Awards Gala", link: "/schedule", read_at: null, created_at: "2026-12-12T14:05:00Z" },
    { id: "n2", kind: "info", title: "Invoice INV-1042 marked paid", link: null, read_at: "2026-12-11T10:00:00Z", created_at: "2026-12-11T09:00:00Z" }]), ...o.tables },
  rpc: { action_items: ok([{ kind: "hours", title: "Submit worked hours", event_name: "Riverside Launch", link: "/schedule", due: "2026-12-11" },
    { kind: "offer", title: "Answer booking offer", event_name: "Evergreen Awards Gala", link: "/schedule", due: "2026-12-15" }]), pilot_today: ok(TODAY), ...o.rpc },
});
test("Notifications (freelancer): brand scope, unread, overdue by platform date", { skip }, async () => {
  const h = await page("notifications", P.notifications, notifFx());
  assert.match(h, FX); uniqIds(h);
  const t = text(h);
  assert.match(t, /1 new/); assert.match(t, /Overdue/); assert.match(t, /Due Tue, Dec 15, 2026/);
  assert.match(h, /data-unread="1"/); assert.match(h, /data-testid="mark-all-read"/); assert.doesNotMatch(h, /data-testid="clock-fallback"/); assert.match(h, /class="small fx-open"/);
});
test("Notifications: action items fail -> error, not 'all caught up'", { skip }, async () => {
  const t = text(await page("notifications-actions-error", P.notifications, notifFx({ rpc: { action_items: bad } })));
  assert.match(t, /Action items couldn't load/); assert.doesNotMatch(t, /all caught up/);
});
test("Notifications: platform clock unavailable -> overdue still computed (Chicago date)", { skip }, async () => {
  const h = await page("notifications-clock", P.notifications, notifFx({ rpc: { pilot_today: bad } }));
  assert.match(text(h), /Overdue/); assert.match(h, /data-testid="clock-fallback"/);
});
test("Notifications: list fails -> error", { skip }, async () => {
  assert.match(text(await page("notifications-error", P.notifications, notifFx({ tables: { notifications: bad } }))), /Notifications couldn't load/);
});

// ---------- Messages ----------
test("Messages: list, new badge, error state", { skip }, async () => {
  const h = await page("messages", P.messages, { rpc: { my_messages: ok([{ id: 7, subject: "Welcome to the MyAVSpace pilot", category: "service", at: "2026-12-10T12:00:00Z", read: false }]) } });
  assert.match(h, FX); assert.match(text(h), /Account notice/); assert.match(h, /href="\/messages\/7"/);
  assert.match(h, /<h1>Messages<\/h1>/); assert.match(h, /Announcements<\/h2>/); assert.doesNotMatch(text(h), /Messages from MyAVSpace/);
  const e = text(await page("messages-error", P.messages, { rpc: { my_messages: bad } }));
  assert.match(e, /Announcements couldn't load/); assert.doesNotMatch(e, /No announcements yet/);
});
test("Message detail: renders; a failed lookup is an error, not a 404", { skip }, async () => {
  const h = await page("message", P.message, { rpc: { my_message: ok({ subject: "Pilot update", category: "news", body: "**New:** Classes are live.", link_url: "/classes", link_label: "See classes", at: "2026-12-10T12:00:00Z" }) } }, { params: { id: "7" } });
  assert.match(h, FX); assert.match(h, /<b>New:<\/b>/); assert.match(text(h), /Turn it off in Settings/);
  assert.match(text(await page("message-error", P.message, { rpc: { my_message: bad } }, { params: { id: "7" } })), /This message couldn't load/);
});

// ---------- History ----------
const histFx = (o = {}) => ({
  tables: { show_notes: ok([{ event_id: "e1", went_well: "Clean handoff", improve: null, remember: "Dock 4 closes at 6", shared: true, updated_at: "2026-12-11T14:03:22.123456+00:00" }]), ...o.tables },
  rpc: { history_shows: ok([{ event_id: "e1", name: "Riverside Launch", venue: "Riverside Hall", city: "Chicago", start_date: "2026-12-10", end_date: "2026-12-10", my_role: "freelancer", positions: "A1", my_note: true, shared_notes: 1 },
    { event_id: "e2", name: "Northwind Summit 2025", venue: null, city: null, start_date: "2025-11-02", end_date: "2025-11-04", my_role: "freelancer", positions: null, my_note: false, shared_notes: 0 }]),
    shared_show_notes: ok([{ author_name: "Sam Ortiz", went_well: "Great comms", improve: null, remember: null, updated_at: "2026-12-11T08:00:00Z" }]), ...o.rpc },
});
test("History: shows, own notes, shared notes", { skip }, async () => {
  const h = await page("history", P.history, histFx());
  assert.match(h, FX); uniqIds(h);
  const t = text(h);
  assert.match(t, /Your notes \(shared\)/); assert.match(t, /Add your notes/); assert.match(t, /Sam Ortiz/); assert.match(t, /the labor company that booked you/);
  assert.equal((h.match(/data-testid="note-save"/g) ?? []).length, 2);
  // Lost-update guard (Issue #47): each form carries the note's exact database version (microseconds kept), or "none".
  const was = [...h.matchAll(/name="was" value="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(was, ["2026-12-11T14:03:22.123456+00:00", "none"]);
});
test("History: saved notes fail to load -> editing paused (no blank forms that would overwrite)", { skip }, async () => {
  const h = await page("history-notes-error", P.history, histFx({ tables: { show_notes: bad } }));
  assert.match(h, /data-testid="notes-error"/); assert.doesNotMatch(h, /data-testid="note-save"/);
});
test("History: shows fail -> error, not 'No past shows yet'", { skip }, async () => {
  const t = text(await page("history-error", P.history, histFx({ rpc: { history_shows: bad } })));
  assert.match(t, /Your past shows couldn't load/); assert.doesNotMatch(t, /No past shows yet/);
});

// ---------- Bulletin ----------
const post = (id, kind, title, o = {}) => ({ id, org_id: "l1", author: "a1", kind, audience: "crew", title, body: o.body ?? null, event_id: null, pinned: !!o.pinned,
  created_at: "2026-12-11T15:00:00Z", orgs: { name: "Lakeside Labor" }, events: null });
const bulFx = (o = {}) => ({ tables: { posts: ok([post("p1", "last_minute", "Need an A2 tonight at Pier 9", { pinned: true, body: "Call 5 PM, 6 hours." }), post("p2", "industry", "New wireless rules take effect in January")]), events: ok([]), ...o.tables },
  rpc: { people_names: ok([{ id: "a1", full_name: "Dana Park" }]) } });
test("Bulletin (freelancer): posts, tabs, ad slot kept, no posting form", { skip }, async () => {
  const h = await page("bulletin", P.bulletin, bulFx());
  assert.match(h, FX); assert.match(h, /data-testid="post"/); assert.match(h, /data-testid="pinned"/); assert.match(h, /data-testid="btab-all"/);
  assert.match(h, /data-ad-slot="bulletin"/, "ad slot still rendered (the database decides who sees ads)");
  assert.doesNotMatch(h, /data-testid="new-post"/, "freelancers can't post");
});
test("Bulletin: posts fail -> error", { skip }, async () => {
  const t = text(await page("bulletin-error", P.bulletin, bulFx({ tables: { posts: bad } })));
  assert.match(t, /Posts couldn't load/); assert.doesNotMatch(t, /No posts yet/);
});
test("Bulletin for a company admin: unchanged (no fx scope, posting form present)", { skip }, async () => {
  const h = await page("bulletin-company", P.bulletin, bulFx(), { who: COMPANY });
  assert.doesNotMatch(h, FX); assert.match(h, /data-testid="new-post"/); assert.match(h, /data-testid="pin-post"/);
});

// ---------- Tasks ----------
const task = (id, title, owner, due, done = false) => ({ id, org_id: "l1", event_id: "e1", title, owner, due, done, orgs: { name: "Lakeside Labor" }, events: { name: "Harbor Tech Expo" } });
const taskFx = (o = {}) => ({ tables: { tasks: ok([task("t1", "Send W-9 to Lakeside", "u1", "2026-12-11"), task("t2", "Pack IEMs", "u1", "2026-12-14"), task("t3", "Someone else's task", "u9", "2026-12-14")]), ...o.tables },
  rpc: { people_names: ok([{ id: "u1", full_name: "Jordan Reyes" }]), pilot_today: ok(TODAY), ...o.rpc } });
test("Tasks (freelancer): only own tasks, overdue by platform date, no add/remove", { skip }, async () => {
  const h = await page("tasks", P.tasks, taskFx());
  assert.match(h, FX);
  const t = text(h);
  assert.match(t, /My tasks/); assert.match(t, /Send W-9/); assert.doesNotMatch(t, /Someone else's task/);
  assert.equal((h.match(/color:var\(--red, #e5322d\)/g) ?? []).length, 1, "exactly the past-due task is red");
  assert.doesNotMatch(h, /data-testid="(add-task|remove-task|clock-fallback)"/);
});
test("Tasks: platform clock unavailable -> Chicago date with a notice", { skip }, async () => {
  const h = await page("tasks-clock", P.tasks, taskFx({ rpc: { pilot_today: bad } }));
  assert.match(h, /data-testid="clock-fallback"/); assert.match(text(h), /Send W-9/);
});
test("Tasks: fail -> error, not 'Nothing assigned to you'", { skip }, async () => {
  const t = text(await page("tasks-error", P.tasks, taskFx({ tables: { tasks: bad } })));
  assert.match(t, /Tasks couldn't load/); assert.doesNotMatch(t, /Nothing assigned/);
});

// ---------- Classes ----------
const cls = (id, title, o = {}) => ({ id, org_id: "l1", org_name: "Lakeside Labor", title, instructor: "Ana Lee", provider: null, class_date: "2026-12-18", start_time: "18:00:00", duration: "2 hrs",
  format: o.format ?? "in_person", location: "Lakeside HQ", price: o.price ?? 0, seats: o.seats ?? 12, taken: o.taken ?? 3, level: "Beginner", description: "Hands-on RF coordination.", status: "open", mine: !!o.mine, can_manage: false });
const clsFx = (o = {}) => ({ tables: { classes: ok([]) }, rpc: { list_classes: ok([cls("c1", "Wireless mics 101"), cls("c2", "Dante Level 2", { format: "online", price: 125, seats: 10, taken: 10 }), cls("c3", "Rigging basics", { mine: true })]), quiz_overview: ok([]), ...o.rpc } });
test("Classes: register, full, registered, canonical price", { skip }, async () => {
  const h = await page("classes", P.classes, clsFx());
  assert.match(h, FX);
  const t = text(h);
  assert.match(t, /\$125\.00/); assert.match(t, /Free/); assert.match(h, /data-testid="registered"/);
  assert.match(h, /<button class="btn sm pri" disabled="" data-testid="register">/, "full class can't be joined");
  assert.doesNotMatch(h, /data-testid="new-class"/);
});
test("Classes: fail -> error, not 'No upcoming classes'", { skip }, async () => {
  const t = text(await page("classes-error", P.classes, clsFx({ rpc: { list_classes: bad } })));
  assert.match(t, /Classes couldn't load/); assert.doesNotMatch(t, /No upcoming classes/);
});

// ---------- Jobs ----------
const job = (id, title, o = {}) => ({ id, org_id: o.org ?? "l9", title, job_type: o.type ?? "Full-time staff", location: "Chicago, IL", pay: "$68k to $78k + benefits", description: "Lead A1 for the house.",
  requirements: ["5 years mixing live events", "Dante certified"], status: "open", orgs: { name: o.orgName ?? "Northwind Productions" }, av_positions: null });
const jobFx = (o = {}) => ({ tables: { jobs: ok([job("j1", "Staff A1"), job("j2", "Tour V1", { type: "Tour contract" })]), job_applications: ok([{ job_id: "j2", status: "reviewing" }]), ...o.tables }, rpc: {} });
test("Jobs (freelancer): apply, application status, withdraw", { skip }, async () => {
  const h = await page("jobs", P.jobs, jobFx());
  assert.match(h, FX);
  assert.equal((h.match(/data-testid="apply-job"/g) ?? []).length, 1); assert.match(h, /data-testid="withdraw-job"/); assert.match(text(h), /Reviewing/);
  assert.doesNotMatch(h, /data-testid="new-job"/);
});
test("Jobs: applications fail -> applying paused (no duplicate applications)", { skip }, async () => {
  const h = await page("jobs-apps-error", P.jobs, jobFx({ tables: { job_applications: bad } }));
  assert.match(h, /data-testid="apps-error"/); assert.doesNotMatch(h, /data-testid="(apply-job|withdraw-job)"/);
});
test("Jobs: list fails -> error", { skip }, async () => {
  const t = text(await page("jobs-error", P.jobs, jobFx({ tables: { jobs: bad } })));
  assert.match(t, /Jobs couldn't load/); assert.doesNotMatch(t, /No open positions/);
});

// ---------- Account pages ----------
test("Help, Support, Settings: freelancer scope and error states", { skip }, async () => {
  const help = await page("help", P.help, { rpc: { content_live: ok([{ id: "h1", kind: "faq", title: "How do I get paid?", body: "Invoices go to the labor company.", link_url: null, link_label: null }]), platform_public: ok({ support_email: "help@example.com" }) } });
  assert.match(help, FX); assert.match(text(help), /How do I get paid\?/);
  assert.match(text(await page("help-error", P.help, { rpc: { content_live: bad, platform_public: ok({}) } })), /Help articles couldn't load/);
  const sup = await page("support", P.support, { rpc: { my_tickets: ok([{ id: "t1", number: 12, kind: "help", subject: "Can't upload W-9", status: "open", target_label: null, updated_at: "2026-12-11T10:00:00Z", unread: true }]) } });
  assert.match(sup, FX); assert.match(text(sup), /New reply/);
  assert.match(text(await page("support-error", P.support, { rpc: { my_tickets: bad } })), /Your requests couldn't load/);
  const set = await page("settings", P.settings, { tables: { profiles: ok({ ad_personalization: true }) }, rpc: { my_comm_prefs: ok({}) } });
  assert.match(set, FX); assert.match(text(set), /Appearance/);
});
