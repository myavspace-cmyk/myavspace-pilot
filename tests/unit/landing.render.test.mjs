// Public landing page redesign: renders the REAL Landing component and the REAL Content Management editor with React's
// server renderer. Content shapes: the live published document (version 3, before the platform sections existed),
// the suggested copy, and admin edits. Also checks every default account-type benefit against a route that exists.
// Runs in CI; skipped locally without node_modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

// Must run before any app module loads: the landing server actions create their own Supabase client (see landing-support).
(await import("node:module")).register("./landing-support/hooks.mjs", import.meta.url);
// The vision sections ship disabled (landing_vision); these tests cover them on. The last test covers off.
process.env.MAVS_FEATURES = "landing_vision";
let render, Landing, Editor, L, V, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: Landing } = await import("../../src/app/landing/Landing.tsx"));
  ({ default: Editor } = await import("../../src/app/admin/content/landing/page.tsx"));
  L = await import("../../src/lib/landing.ts");
  V = await import("../../src/lib/landing-vision.ts");
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

// The live published landing document (version 3), as returned by landing_public().
const LIVE = {
  hero: { title1: "THE AV INDUSTRY", title2: "MARKETPLACE", tagline: "Connect. Collaborate. Create.", body: "One network connecting the companies, professionals, services, equipment, and opportunities that power live events.",
    image: "/brand/hero-live-events.webp", image_alt: "AV crew at a live event", join_label: "JOIN MAVS", login_label: "LOGIN", show_phones: true, phone1_image: "", phone2_image: "" },
  banner: { show: false, text: "", link: "", link_label: "" },
  explore: { show: true, title: "Explore the Industry", subtitle: "Everything you need for live-event production, all in one place.", categories: [
    { key: "crew", title: "Crew & Professionals", desc: "Freelance AV technicians.", icon: "users", image: "", image_alt: "", link: "/gigs", show: true },
    { key: "transport", title: "Transportation & Logistics", desc: "Trucking.", icon: "truck", image: "", image_alt: "", link: "", show: true }] },
  ecosystem: { show: true, nodes: ["AV Companies", "Professionals", "Equipment Rental", "Business Services", "Event Services", "Transportation", "Production Services", "Venues"] },
  join: { show: true, title1: "JOIN THE MAVS", title2: "OPEN MARKETPLACE", subtitle: "Built for the people and businesses behind live events.", body: "Discover opportunities.", benefits: ["Find trusted companies & professionals"], cta_label: "JOIN MAVS" },
  strip: { show: true, images: [{ image: "", alt: "", label: "Cameras" }] },
  footer: { about: "MyAVSpace is the live events marketplace from MAVS Ventures.", social: { instagram: "", linkedin: "", facebook: "", youtube: "" }, copyright: "MAVS Ventures" },
  pages: [], contact: { support_email: "help@example.com", support_phone: null, website_url: null, registration_open: true, registration_closed_message: "New sign-ups are paused for now. Please check back soon." },
};
function page(name, c) {
  const out = render(Landing({ c }));
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML landing-${name} ${Buffer.from(out).toString("base64")}`);
  if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `landing-${name}.html`), out); }
  return out;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (h, id) => (h.match(new RegExp(`data-testid="${id}"`, "g")) ?? []).length;

test("Live content (no platform sections saved yet): eight account types, six-stage lifecycle, no pilot note, example show", { skip }, () => {
  const h = page("live", LIVE); const t = text(h);
  assert.equal(count(h, "lp-role"), 8); assert.equal(count(h, "lp-step"), 6); assert.equal(count(h, "lp-join-path"), 8);
  for (const k of ["planner", "production", "labor_dept", "labor_provider", "freelancer", "internal", "warehouse", "rental"]) assert.match(h, new RegExp(`data-role="${k}"`));
  assert.doesNotMatch(h, /data-testid="lp-pilot"/);
  assert.match(t, /Example show/); assert.match(t, /Crew 12 of 14 confirmed/);
  assert.doesNotMatch(h, /lp-phone-a|lp-phone-b|ph-search|Reviews coming soon|Marketplace<\/p>/, "old marketplace phone mockups are gone");
  assert.match(t, /Planned Client directory/, "planned features are labelled");
  assert.match(h, /href="#who"/); assert.match(h, /href="#how"/); assert.match(h, /data-testid="lp-join"/); assert.match(h, /data-testid="lp-login"/);
  assert.match(t, /Explore the Industry/, "admin-managed sections are kept"); assert.match(t, /Coming soon/);
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "unique ids");
  for (const m of h.matchAll(/<img [^>]*>/g)) assert.match(m[0], /alt="/, "every image has alt text");
});

test("Suggested copy: platform headline, truthful join section", { skip }, () => {
  const c = { ...LIVE, hero: { ...LIVE.hero, ...L.SUGGESTED_COPY.hero }, join: { ...LIVE.join, ...L.SUGGESTED_COPY.join }, ecosystem: { ...LIVE.ecosystem, ...L.SUGGESTED_COPY.ecosystem } };
  const t = text(page("suggested", c));
  assert.match(t, /ONE INDUSTRY\. ONE CONNECTED ECOSYSTEM\. ENDLESS POSSIBILITIES\./); assert.match(t, /Connect\. Plan\. Resource\. Execute\. Manage\. Grow\./);
  assert.match(t, /from the first conversation to the final payment/);
  assert.doesNotMatch(t, /OPEN MARKETPLACE|THE AV INDUSTRY MARKETPLACE/);
  assert.match(t, /Labor departments, warehouse teams and in-house staff join their production company's account, and an admin confirms them/); assert.match(t, /Billing is currently off/);
  assert.doesNotMatch(t, /guaranteed|payments? (are|is) processed|get paid through/i);
  for (const s of [L.SUGGESTED_COPY.hero.title1, L.SUGGESTED_COPY.hero.title2, L.SUGGESTED_COPY.join.title2]) assert.ok(s.length <= 40, "fits the editor's 40-character headline limit");
});

test("Admin edits: custom text, hidden card and sections, planned items, text never rendered as HTML", { skip }, () => {
  const roles = { show: true, title: "Who joins", subtitle: "Pick yours", cards: [
    { key: "planner", title: "Planners <b>now</b>", who: "Agencies", benefits: ["Approve quotes", "<script>alert(1)</script>"], planned: ["Venue search"], show: true },
    { key: "internal", title: "Staff", who: "", benefits: [], planned: [], show: false },
    { key: "bogus", title: "Injected", who: "", benefits: [], planned: [], show: true }] };
  const h = page("edited", { ...LIVE, roles, workflow: { show: false }, pilot: { show: false, text: "x" } });
  const t = text(h);
  assert.equal(count(h, "lp-role"), 7, "hidden card removed, unknown key ignored, missing keys use defaults");
  assert.match(h, /Planners &lt;b&gt;now&lt;\/b&gt;/); assert.doesNotMatch(h, /<script>/); assert.match(h, /&lt;script&gt;/);
  assert.match(t, /Planned Venue search/); assert.doesNotMatch(h, /data-testid="(lp-step|lp-pilot)"/); assert.doesNotMatch(t, /Injected/);
  const none = page("no-sections", { ...LIVE, roles: { show: false }, workflow: { show: false }, pilot: { show: false }, explore: { ...LIVE.explore, show: false } });
  assert.doesNotMatch(none, /href="#(who|how|explore)"/, "nav links only for shown sections");
});

test("Sign-ups closed: the closed message shows; admin screenshot replaces the example show", { skip }, () => {
  const h = page("closed", { ...LIVE, contact: { ...LIVE.contact, registration_open: false }, hero: { ...LIVE.hero, phone1_image: "/brand/hero-live-events.webp" } });
  assert.match(h, /data-testid="lp-closed"/); assert.match(text(h), /New sign-ups are paused/);
  assert.match(h, /class="lp-example-shot"/); assert.doesNotMatch(text(h), /Crew 12 of 14/);
  const two = page("two-shots", { ...LIVE, hero: { ...LIVE.hero, phone1_image: "/brand/a.webp", phone2_image: "/brand/b.webp" } });
  assert.equal(count(two, "lp-shot"), 2, "previously configured second screenshot still shows");
  assert.equal(count(page("shot2-only", { ...LIVE, hero: { ...LIVE.hero, phone2_image: "/brand/b.webp" } }), "lp-shot"), 1);
  assert.doesNotMatch(text(page("undo-copy", { ...LIVE, previous_copy: { hero: { title1: "SECRET DRAFT" } } })), /SECRET DRAFT/, "undo copy is never rendered");
});

test("Clamping: oversized admin input is trimmed to safe sizes", { skip }, () => {
  const p = L.platformOf({ pilot: { text: "x".repeat(5000) }, roles: { cards: [{ key: "freelancer", title: "F", benefits: Array(20).fill("b"), planned: Array(9).fill("p") }] }, workflow: { steps: Array(20).fill({ title: "s", body: "b" }) } });
  assert.equal(p.pilot.text.length, L.LIMITS.text); const f = p.roles.cards.find((c) => c.key === "freelancer");
  assert.equal(f.benefits.length, L.LIMITS.roleBenefits); assert.equal(f.planned.length, L.LIMITS.rolePlanned); assert.equal(p.workflow.steps.length, L.LIMITS.steps);
});

// Industry photography, Warehouse Management, the network diagram and the one-line Join headline.
const SEED = JSON.parse(readFileSync("supabase/migrations/20261209032444_landing_page.sql", "utf8").split("$j$")[1]);
test("Explore the Industry: a photo on every category card, Warehouse Management added, Transportation & Logistics kept", { skip }, () => {
  const c = { ...LIVE, explore: SEED.explore, strip: SEED.strip, ecosystem: SEED.ecosystem };
  const h = page("photos", c); const t = text(h);
  assert.equal(count(h, "lp-cat"), 9, "8 seeded categories + Warehouse Management");
  assert.equal(count(h, "lp-cat-photo"), 9, "every card has a built-in photo"); assert.doesNotMatch(h, /lp-cat-fill/, "no empty gradient cards");
  assert.match(t, /Transportation & Logistics/); assert.match(t, /Warehouse Management/);
  assert.ok(t.indexOf("Transportation & Logistics") < t.indexOf("Warehouse Management"), "warehouse sits after transportation");
  const wh = /<a href="\/warehouse" class="lp-cat"[^]*?<\/a>/.exec(h)?.[0] ?? "";
  assert.match(wh, /lp-cat-warehouse-800\.webp/); assert.doesNotMatch(wh, /Coming soon/, "warehouse tools exist, so no Coming soon label");
  assert.match(t, /Business Services[^]*Coming soon/, "unbuilt categories keep Coming soon");
  const cats = [...h.matchAll(/src="(\/brand\/lp-cat-[a-z-]+-800\.webp)"/g)].map((m) => m[1]); assert.equal(new Set(cats).size, 9, "nine distinct photos");
  for (const m of h.matchAll(/\/brand\/lp-[a-z-]+-(?:480|800)\.webp/g)) assert.ok(existsSync(join("public", m[0])), `${m[0]} exists`);
  assert.equal(count(h, "lp-strip-photo"), 6, "photo strip filled"); assert.doesNotMatch(h, /lp-strip-fill/);
  assert.match(h, /src="\/brand\/lp-strip-cameras-800\.webp" [^>]*alt="Cameras"/, "the Cameras cell shows a camera operator");
  for (const m of h.matchAll(/<img [^>]*lp-(?:cat|strip)-[^>]*>/g)) { assert.match(m[0], /loading="lazy"/); assert.match(m[0], /srcset="[^"]+480w[^"]+800w"/i); assert.match(m[0], /width="800" height="600"/); }
  const up = page("photo-upload", { ...c, explore: { ...c.explore, categories: c.explore.categories.map((x) => x.key === "crew" ? { ...x, image: "/brand/mine.webp", image_alt: "Our crew" } : x) } });
  assert.match(up, /src="\/brand\/mine\.webp" alt="Our crew"/, "an uploaded photo wins"); assert.doesNotMatch(up, /lp-cat-crew-800/);
  const hidden = page("warehouse-hidden", { ...c, explore: { ...c.explore, categories: [...c.explore.categories, { ...L.WAREHOUSE_CATEGORY, show: false }] } });
  assert.equal(count(hidden, "lp-cat"), 8, "a saved, hidden Warehouse category stays hidden");
});
test("Network diagram: Warehouse Management separate, Transportation & Logistics combined into one node, original icons kept", { skip }, () => {
  const n = L.ecosystemOf(SEED.ecosystem.nodes);
  assert.deepEqual(n.map((x) => x.label), ["AV Companies", "Professionals", "Equipment Rental", "Warehouse Management", "Business Services", "Event Services", "Transportation & Logistics", "Production Services", "Venues"]);
  assert.deepEqual(n.filter((x) => x.label !== "Warehouse Management").map((x) => x.icon), L.NODE_ICONS, "existing nodes keep their icons (truck for Transportation & Logistics)");
  assert.equal(n.filter((x) => /logistic|transport/i.test(x.label)).length, 1, "one transport node, no separate Logistics");
  const both = L.ecosystemOf(["Planners", "Transportation", "Logistics", "Venues"]).map((x) => x.label);
  assert.deepEqual(both, ["Planners", "Transportation & Logistics", "Venues", "Warehouse Management"], "separate labels merge into one; warehouse added at the end when nothing is related");
  const sug = L.ecosystemOf(L.SUGGESTED_COPY.ecosystem.nodes).map((x) => x.label);
  assert.equal(sug.length, 10); assert.equal(sug[sug.indexOf("Warehouse Management") + 1], "Transportation & Logistics");
  assert.deepEqual(L.ecosystemOf(["Warehouse", "Freight & logistics"]).map((x) => x.label), ["Warehouse", "Freight & logistics"], "admin wording kept, nothing duplicated");
  assert.ok(L.ecosystemOf(Array.from({ length: 12 }, (_, i) => `N${i}`)).length <= 10);
  const h = page("diagram", { ...LIVE, ecosystem: SEED.ecosystem });
  assert.equal(count(h, "lp-eco-node"), 9); assert.match(h, /aria-label="MyAVSpace connects [^"]*Warehouse Management[^"]*Transportation &amp; Logistics/);
  assert.doesNotMatch(h, />Logistics</, "no standalone Logistics label");
  assert.match(h, /<image href="\/brand-logo\/header\.png"/, "logo from the Super Admin upload (stable address)");
});
test("Join headline: OPEN MARKETPLACE is sized to stay on one line", { skip }, () => {
  const h = page("join-fit", LIVE);
  assert.match(h, /<h2 id="lp-join" class="lp-h2 lp-h2-big lp-h2-fit" style="--fit:16"/);
  const css = readFileSync("src/app/landing/landing.css", "utf8");
  assert.match(css, /\.lp-h2-fit\{font-size:min\(60px,calc\(100cqi \/ \(var\(--fit\) \* \.8\)\)\)\}/); assert.match(css, /\.lp-h2-fit span\{white-space:nowrap\}/);
  assert.match(readFileSync("src/app/typography.css", "utf8"), /\.lp-h2,/, "Merriweather Bold still applies");
});
// Every default benefit is backed by a page that exists in the app (claims checked against routes).
const BACKED = {
  planner: ["requests", "events/[id]", "schedule", "events/[id]", "events/[id]"],
  production: ["requests", "events/[id]/day", "warehouse", "events/[id]", "tasks"],
  labor_dept: ["events/[id]", "crew", "events/[id]", "events/[id]"],
  labor_provider: ["crew", "schedule", "gigs", "schedule", "events/[id]/bill"],
  freelancer: ["gigs", "schedule", "profile", "invoices", "quiz"],
  internal: ["schedule", "events/[id]/sheet", "notifications", "history"],
  warehouse: ["warehouse", "events/[id]/gear", "warehouse", "events/[id]/wrap"],
  rental: ["rentals", "rentals", "rentals", "rentals"],
};
test("Account-type benefits map to existing pages", { skip }, () => {
  for (const card of L.PLATFORM_DEFAULT.roles.cards) {
    assert.equal(card.benefits.length, BACKED[card.key].length, `${card.key}: every benefit has a route`);
    for (const r of BACKED[card.key]) assert.ok(existsSync(join("src/app", r, "page.tsx")), `${card.key}: /${r} exists`);
  }
});

async function editor(over = {}) {
  globalThis.fetch = async () => { throw new Error("no network in tests"); };
  const sb = fakeSupabase({ rpc: { admin_landing: { data: { draft: LIVE, version: 3, updated_at: "2026-12-09T15:00:00Z", updated_by: "admin@example.com", published_at: "2026-12-09T15:48:35Z",
    published_by: "admin@example.com", unpublished_changes: false, versions: [{ version: 3, at: "2026-12-09T15:48:35Z", by: "admin@example.com" }], pages: [], ...over }, error: null } } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "a1" }, profile: { full_name: "Admin" }, memberships: [], membershipsError: false, freelancerOf: [], isFreelancer: false };
  return render(await Editor({ searchParams: Promise.resolve({}) }));
}
test("Editor: suggested copy warns and needs confirmation when the draft has unpublished work; undo when loaded", { skip }, async () => {
  const clean = await editor();
  assert.match(clean, /data-testid="landing-suggested"/); assert.doesNotMatch(clean, /data-testid="(suggested-warning|suggested-confirm)"/);
  const dirty = await editor({ unpublished_changes: true });
  assert.match(dirty, /data-testid="suggested-warning"/); const box = /<input [^>]*data-testid="suggested-confirm"[^>]*>/.exec(dirty)?.[0] ?? "";
  assert.match(box, /name="confirm"/); assert.match(box, /required=""/); assert.match(box, /type="checkbox"/);
  const loaded = await editor({ draft: { ...LIVE, previous_copy: { hero: { title1: "OLD" } } }, unpublished_changes: true });
  assert.match(loaded, /data-testid="landing-undo-suggested"/); assert.doesNotMatch(loaded, /data-testid="landing-suggested"/);
  assert.match(loaded, /name="h_phone1"/); assert.match(loaded, /name="h_phone2"/);
});
test("Content Management editor: platform fields, suggested-copy button, phone fields kept", { skip }, async () => {
  const h = await editor();
  assert.match(h, /data-testid="landing-platform"/); assert.match(h, /data-testid="landing-suggested"/); assert.match(h, /data-testid="landing-publish"/);
  for (const k of ["planner", "production", "labor_dept", "labor_provider", "freelancer", "internal", "warehouse", "rental"]) assert.match(h, new RegExp(`name="r_${k}_benefits"`));
  assert.match(h, /name="w_5_title"/); assert.match(h, /name="p_text"/); assert.match(h, /Screenshot 2/); assert.match(h, /name="h_title1"/);
});

// Server actions (real code): the overwrite guard is enforced on the server, not only by the form.
let actions = null; try { actions = await import("../../src/app/admin/content/landing/actions.ts"); } catch (e) { if (process.env.CI) throw e; }
async function act(fn, form, state) {
  const sb = fakeSupabase({ rpc: { admin_landing: { data: state, error: null }, admin_landing_save: { data: null, error: null }, admin_landing_publish: { data: 4, error: null } } });
  globalThis.__TEST_SESSION__ = { supabase: sb };
  const fd = new FormData(); Object.entries({ was: state.updated_at ?? "", ...form }).forEach(([k, v]) => { if (v !== undefined) fd.set(k, v); });
  let to = ""; try { await fn(fd); } catch (e) { to = String(e.message); }
  return { to: decodeURIComponent(to.replace(/\+/g, " ")), saves: sb.calls.filter((c) => c[1] === "admin_landing_save").map((c) => c[2].p),
    published: sb.calls.some((c) => c[1] === "admin_landing_publish"), restored: sb.calls.some((c) => c[1] === "admin_landing_restore") };
}
test("Actions: suggested copy refuses to overwrite unpublished work without confirmation; keeps undo copy; undo restores; publish strips it", { skip: skip || !actions }, async () => {
  const dirty = { draft: { ...LIVE, hero: { ...LIVE.hero, title1: "MY UNPUBLISHED HEADLINE" } }, unpublished_changes: true };
  const refused = await act(actions.loadSuggestedCopy, {}, dirty);
  assert.equal(refused.saves.length, 0, "nothing saved"); assert.match(refused.to, /err=Nothing changed/);
  const done = await act(actions.loadSuggestedCopy, { confirm: "1" }, dirty);
  assert.equal(done.saves.length, 1); const p = done.saves[0];
  assert.equal(p.hero.title1, "ONE INDUSTRY. ONE CONNECTED ECOSYSTEM."); assert.equal(p.previous_copy.hero.title1, "MY UNPUBLISHED HEADLINE");
  assert.equal(p.hero.image, LIVE.hero.image, "pictures kept"); assert.deepEqual(p.explore, LIVE.explore, "other sections kept");
  const clean = await act(actions.loadSuggestedCopy, {}, { draft: LIVE, unpublished_changes: false });
  assert.equal(clean.saves.length, 1, "no confirmation needed when the draft matches live");
  const undo = await act(actions.undoSuggestedCopy, {}, { draft: p, unpublished_changes: true });
  assert.equal(undo.saves[0].hero.title1, "MY UNPUBLISHED HEADLINE"); assert.equal(undo.saves[0].previous_copy, undefined);
  const pub = await act(actions.publishLanding, {}, { draft: p, unpublished_changes: true });
  assert.equal(pub.saves.length, 1); assert.equal(pub.saves[0].previous_copy, undefined, "undo copy never published"); assert.match(pub.to, /Published/);
});

test("Actions: two admins at once: a write based on an older draft is refused and changes nothing", { skip: skip || !actions }, async () => {
  const now = { draft: LIVE, unpublished_changes: true, updated_at: "2026-12-12T20:05:00Z", updated_by: "other@example.com" };
  const stale = { was: "2026-12-12T19:00:00Z" };
  for (const fn of [actions.saveLanding, actions.publishLanding, actions.loadSuggestedCopy, actions.undoSuggestedCopy, actions.restoreLanding]) {
    const r = await act(fn, { ...stale, confirm: "1", version: "2" }, now);
    assert.equal(r.saves.length, 0, `${fn.name}: nothing saved`); assert.equal(r.published, false); assert.equal(r.restored, false);
    assert.match(r.to, /changed by other@example.com after you opened this page/, fn.name);
  }
  const missing = await act(actions.publishLanding, { was: undefined }, { ...now });
  assert.equal(missing.published, false, "a form without the fingerprint is refused");
  const current = await act(actions.publishLanding, {}, { ...now });
  assert.equal(current.published, true, "control: the current fingerprint publishes");
  const none = await act(actions.publishLanding, {}, { ...now, updated_at: undefined });
  assert.equal(none.published, true, "never-saved draft (no timestamp) still publishes with matching empty fingerprint");
});

test("Editor and save: Warehouse Management fields appear and are saved with the draft", { skip: skip || !actions }, async () => {
  const h = await editor(); assert.match(h, /name="cat_warehouse_title"/); assert.match(h, /data-testid="cat-new"/);
  const form = {}; for (const x of L.categoriesOf(LIVE)) Object.assign(form, { [`cat_${x.key}_title`]: x.title, [`cat_${x.key}_link`]: x.link, [`cat_${x.key}_show`]: "1" });
  const r = await act(actions.saveLanding, { ...form, eco_nodes: LIVE.ecosystem.nodes.join("\n") }, { draft: LIVE, unpublished_changes: false });
  assert.equal(r.saves.length, 1); const keys = r.saves[0].explore.categories.map((x) => x.key);
  assert.deepEqual(keys, ["crew", "transport", "warehouse"]); assert.equal(r.saves[0].explore.categories[2].link, "/warehouse");
});

test("Editor keeps the approved account-type benefits editable, and saving keeps them (all eight types)", { skip: skip || !actions }, async () => {
  const h = await editor();
  const unesc = (s) => s.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
  const form = {};
  for (const c of L.PLATFORM_DEFAULT.roles.cards) {
    const ta = new RegExp(`<textarea[^>]*name="r_${c.key}_benefits"[^>]*>([^<]*)</textarea>`).exec(h);
    assert.ok(ta, `${c.key}: benefits field present`);
    assert.equal(unesc(ta[1]).trim(), c.benefits.join("\n"), `${c.key}: approved benefits prefilled`);
    const pl = new RegExp(`<textarea[^>]*name="r_${c.key}_planned"[^>]*>([^<]*)</textarea>`).exec(h);
    assert.ok(pl, `${c.key}: planned field present`); assert.equal(unesc(pl[1]).trim(), c.planned.join("\n"));
    Object.assign(form, { [`r_${c.key}_title`]: c.title, [`r_${c.key}_who`]: c.who, [`r_${c.key}_show`]: "1", [`r_${c.key}_benefits`]: c.benefits.join("\n"), [`r_${c.key}_planned`]: c.planned.join("\n") });
  }
  for (const x of L.categoriesOf(LIVE)) Object.assign(form, { [`cat_${x.key}_title`]: x.title, [`cat_${x.key}_show`]: "1" });
  const r = await act(actions.saveLanding, { ...form, r_show: "1" }, { draft: LIVE, unpublished_changes: false });
  assert.equal(r.saves.length, 1);
  const saved = r.saves[0].roles.cards;
  assert.deepEqual(saved.map((c) => c.key), L.PLATFORM_DEFAULT.roles.cards.map((c) => c.key));
  for (const c of L.PLATFORM_DEFAULT.roles.cards) {
    const s = saved.find((x) => x.key === c.key); assert.deepEqual(s.benefits, c.benefits, `${c.key}: benefits saved`); assert.deepEqual(s.planned, c.planned);
  }
  assert.ok(L.PLATFORM_DEFAULT.roles.cards.find((c) => c.key === "production").planned.includes("Client directory"), "unbuilt feature stays Planned");
  const page2 = text(page("saved-roles", { ...LIVE, roles: r.saves[0].roles }));
  for (const c of L.PLATFORM_DEFAULT.roles.cards) for (const b of c.benefits) assert.ok(page2.includes(b), `${c.key}: "${b}" shown after save`);
});

test("Vision sections: pillars and challenges show today vs next; future vision is one clearly introduced section", { skip }, () => {
  const h = page("vision", LIVE); const t = text(h);
  assert.match(t, /An Entire Industry\. Finally Connected\./); assert.match(t, /Why MyAVSpace is different/); assert.match(t, /Our Commitment to the Industry/);
  assert.match(h, /data-testid="lp-positioning"/); assert.match(t, /The Connected Live Events Industry/);
  assert.equal(count(h, "lp-pillar"), 6);
  for (const k of ["Connect", "Plan", "Resource", "Execute", "Manage", "Grow"]) assert.match(t, new RegExp(`${k} `));
  for (const m of h.matchAll(/<li class="lp-pillar" data-testid="lp-pillar">(.*?)<\/li>/g)) assert.match(m[1], /lp-now">Today</);
  assert.equal(count(h, "lp-challenge"), 8);
  for (const m of h.matchAll(/<li data-testid="lp-challenge">(.*?)<\/li>/g)) { assert.match(m[1], />Today</); assert.match(m[1], />Next</); }
  // Future vision: one section, the approved introduction, no per-card labels, and nothing from it outside the section.
  const fut = /<section id="future"[^>]*>(.*?)<\/section>/s.exec(h)?.[1] ?? ""; assert.ok(fut, "future section present");
  assert.match(fut, /The Future We Are Building/);
  assert.ok(text(fut).includes(V.FUTURE.intro), "approved introduction"); assert.match(V.FUTURE.intro, /new capabilities introduced as development and testing are completed/);
  assert.equal(count(fut, "lp-future-item"), 10); assert.doesNotMatch(fut, /Not available yet/);
  const outside = text(h.replace(fut, ""));
  for (const f of V.FUTURE.items) for (const s of [f.topic, f.title]) assert.ok(!outside.includes(s), `"${s}" appears only in the future section`);
  const today = [...V.PILLARS.map((p) => p.today), ...V.DIFFERENT.challenges.map((c) => c.today), ...L.PLATFORM_DEFAULT.roles.cards.flatMap((c) => c.benefits)].join(" | ");
  assert.doesNotMatch(today, /offline|verified credential|marketplace|\bAI\b|(?<!no )payments? (run|processed|connected)|analytics|venue intelligence|in sync automatically/i, "no future capability is claimed as available today");
  assert.doesNotMatch(t, /offline mode (is|now) available|payments? (are|is) processed|verified credentials are available/i);
  assert.match(h, /href="#future"/);
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "unique ids");
});

test("Account cards match sign-up and company roles", { skip }, () => {
  const path = Object.fromEntries(L.PLATFORM_DEFAULT.roles.cards.map((c) => [c.key, V.JOIN_PATH[c.key]]));
  assert.deepEqual(path, { planner: "Sign up as a company", production: "Sign up as a company", labor_dept: "Role in a production company", labor_provider: "Sign up as a company",
    freelancer: "Sign up as a freelancer", internal: "Role in a production company", warehouse: "Role in a production company", rental: "Option for production companies" });
  // Sign-up offers exactly: new company (planner / production / labor), joining a company, freelancer (src/app/signup/page.tsx).
  const su = readFileSync("src/app/signup/page.tsx", "utf8");
  assert.match(su, /\["planner", "Event planner"\], \["production", "AV production company"\], \["labor", "Labor \/ crew company"\]/);
  assert.match(su, /\["join", "I'm joining my company"/); assert.match(su, /\["freelancer", "I'm a freelance technician"/);
  // Departments are labor and warehouse inside production companies; renting gear is a production-company setting.
  assert.match(readFileSync("src/app/team/page.tsx", "utf8"), /<option value="labor">Labor<\/option><option value="warehouse">Warehouse<\/option>/);
  const t = text(page("roles-accuracy", LIVE));
  assert.doesNotMatch(t, /sign up as a (warehouse|rental|labor department)|rental (company )?account/i, "no new registration paths are implied");
  assert.match(t, /Not a separate account/);
  const sub = L.PLATFORM_DEFAULT.roles.subtitle; assert.ok(sub.length <= 200, "roles subtitle fits the editor");
  for (const c of L.PLATFORM_DEFAULT.roles.cards) assert.ok(c.who.length <= 160, `${c.key}: description fits the editor`);
});

// The REAL published document (version 3, read from the pilot with a read-only query on 2026-12-13; draft = published).
// Walks the founder's publishing path: load suggested copy -> preview (the real admin preview route) -> undo / publish ->
// restore. Also checks compatibility: the old document renders with every approved photo and working links.
const V3 = JSON.parse(readFileSync(new URL("./fixtures/landing-published-v3.json", import.meta.url), "utf8"));
const PUBLIC = { ...V3, pages: [], contact: LIVE.contact };
const emit = (name, out) => { if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML landing-${name} ${Buffer.from(out).toString("base64")}`); return out; };
const hrefs = (h) => [...new Set([...h.matchAll(/ href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))];
// A path resolves to src/app/<segments>/page.tsx, where a segment may also match one dynamic [param] folder.
const routeExists = (p) => {
  let dirs = ["src/app"];
  for (const seg of p.split(/[?#]/)[0].split("/").filter(Boolean)) dirs = dirs.flatMap((d) => existsSync(join(d, seg)) ? [join(d, seg)] : existsSync(d) ? readdirSync(d).filter((x) => /^\[[^.\]]+\]$/.test(x)).map((x) => join(d, x)) : []);
  return dirs.some((d) => existsSync(join(d, "page.tsx")) || existsSync(join(d, "route.ts")));
};

test("Published v3 content: renders unchanged copy with all approved photos, every link goes somewhere real", { skip }, () => {
  const h = page("v3-published", PUBLIC); const t = text(h);
  assert.match(t, /THE AV INDUSTRY MARKETPLACE/, "live headline unchanged until an admin publishes");
  assert.equal(count(h, "lp-role"), 8); assert.equal(count(h, "lp-step"), 6);
  for (const c of V3.explore.categories) assert.ok(t.includes(c.title), `${c.key} category kept`);
  assert.match(t, /Warehouse Management/);
  const imgs = [...h.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
  assert.ok(imgs.length >= 16, "hero, 9 category and 6 strip photos");
  for (const i of imgs) { const src = / src="([^"]*)"/.exec(i)?.[1] ?? "";
    // The logo comes from the Super Admin upload through its stable address (src/app/brand-logo/[file]/route.ts).
    if (/^\/brand-logo\/(header|watermark|watermark-dark|favicon)\.png$/.test(src)) { assert.ok(existsSync("src/app/brand-logo/[file]/route.ts"), "logo route exists"); continue; }
    assert.match(src, /^\/brand\/[A-Za-z0-9_.-]+$/, `built-in photo: ${src}`); assert.ok(existsSync(join("public", src)), `${src} exists`); }
  for (const i of imgs) for (const m of (/ srcSet="([^"]*)"/.exec(i)?.[1] ?? "").matchAll(/(\/brand\/[^\s,]+)/g)) assert.ok(existsSync(join("public", m[1])), `${m[1]} exists`);
  for (const l of hrefs(h)) {
    if (l.startsWith("#")) assert.ok(h.includes(` id="${l.slice(1)}"`), `anchor ${l} has a target`);
    else if (l.startsWith("/") && !l.startsWith("/brand/")) assert.ok(routeExists(l), `link ${l} goes to a page`);
    else assert.match(l, /^(https:\/\/|mailto:|\/brand\/)/, `link ${l}`);
  }
  for (const p of ["/signup", "/login"]) assert.ok(hrefs(h).includes(p), `${p} call to action present`);
  const legal = readFileSync("src/app/legal/[doc]/page.tsx", "utf8");
  for (const l of hrefs(h).filter((x) => x.startsWith("/legal/"))) assert.match(legal, new RegExp(`[{,]\\s*${l.slice(7)}:`), `${l} is a known legal document`);
});

test("Publishing path on the real v3 document: load suggested copy, preview, undo, publish, restore", { skip: skip || !actions }, async () => {
  const loaded = await act(actions.loadSuggestedCopy, {}, { draft: V3, unpublished_changes: false });
  assert.equal(loaded.saves.length, 1, "draft saved once (no confirmation needed: no unpublished work)"); const d = loaded.saves[0];
  assert.equal(d.hero.title1, L.SUGGESTED_COPY.hero.title1); assert.equal(d.hero.title2, L.SUGGESTED_COPY.hero.title2); assert.equal(d.join.title2, L.SUGGESTED_COPY.join.title2);
  for (const k of ["image", "image_alt", "join_label", "login_label", "show_phones", "phone1_image", "phone2_image"]) assert.deepEqual(d.hero[k], V3.hero[k], `hero.${k} kept`);
  for (const k of ["explore", "strip", "footer", "login", "banner"]) assert.deepEqual(d[k], V3[k], `${k} not overwritten`);
  assert.equal(d.join.cta_label, V3.join.cta_label, "CTA label kept"); assert.equal(d.join.show, V3.join.show);
  assert.deepEqual(d.previous_copy.hero, { title1: V3.hero.title1, title2: V3.hero.title2, tagline: V3.hero.tagline, body: V3.hero.body }, "undo copy kept");
  assert.ok(JSON.stringify(d).length < 60000, "fits landing_check's 60,000-character limit");
  // Preview: the real admin preview route renders the draft (what the founder sees before publishing).
  const { default: Preview } = await import("../../src/app/admin/content/landing/preview/page.tsx");
  globalThis.__TEST_SESSION__ = { supabase: fakeSupabase({ rpc: { admin_landing: { data: { draft: d }, error: null }, landing_public: { data: PUBLIC, error: null } } }) };
  const ph = emit("v3-suggested-preview", render(await Preview())); const pt = text(ph);
  assert.match(pt, /ONE INDUSTRY\. ONE CONNECTED ECOSYSTEM\. ENDLESS POSSIBILITIES\./); assert.match(pt, /JOIN THE CONNECTED LIVE EVENTS INDUSTRY/);
  assert.doesNotMatch(pt, /THE AV INDUSTRY MARKETPLACE|OPEN MARKETPLACE/); assert.doesNotMatch(ph, /previous_copy/);
  for (const c of V3.explore.categories) assert.ok(pt.includes(c.title), `${c.key} category still in preview`);
  // Undo puts the exact old text back.
  const undone = await act(actions.undoSuggestedCopy, {}, { draft: d, unpublished_changes: true });
  const u = undone.saves[0]; assert.deepEqual(u.hero, V3.hero); assert.deepEqual(u.join, V3.join); assert.deepEqual(u.ecosystem, V3.ecosystem); assert.equal(u.previous_copy, undefined);
  // Publish strips the undo copy first, then publishes.
  const pub = await act(actions.publishLanding, {}, { draft: d, unpublished_changes: true });
  assert.equal(pub.saves[0].previous_copy, undefined); assert.ok(pub.published); assert.match(pub.to, /Published \(version 4\)/);
  // Rollback: restoring version 3 copies it into the draft (then publish again).
  const sb = fakeSupabase({ rpc: { admin_landing: { data: { draft: d, unpublished_changes: false }, error: null } } }); globalThis.__TEST_SESSION__ = { supabase: sb };
  const fd = new FormData(); fd.set("was", ""); fd.set("version", "3"); let to = ""; try { await actions.restoreLanding(fd); } catch (e) { to = decodeURIComponent(String(e.message).replace(/\+/g, " ")); }
  assert.deepEqual(sb.calls.find((c) => c[1] === "admin_landing_restore")?.[2], { p_version: 3 }); assert.match(to, /Version 3 copied into the draft/);
});

test("landing_vision off: today's landing page, none of the vision sections or the Vision link", { skip }, () => {
  const prev = process.env.MAVS_FEATURES; delete process.env.MAVS_FEATURES;
  try {
    const h = page("vision-off", LIVE);
    for (const id of ["lp-positioning", "lp-connected", "lp-pillar", "lp-join-path", "lp-challenge", "lp-future", "lp-future-item"]) assert.equal(count(h, id), 0, id);
    for (const sec of ["connected", "pillars", "different", "future", "commitment"]) assert.doesNotMatch(h, new RegExp(`id="${sec}"`), sec);
    assert.doesNotMatch(h, /href="#future"/);
    assert.match(h, /data-testid="lp-join"/); assert.match(h, /data-testid="lp-login"/);
    assert.equal(count(h, "lp-role"), 6, "today's six account types"); assert.doesNotMatch(h, /data-role="warehouse"|data-role="rental"/);
    assert.match(text(h), /From the first quote to the final strike/, "today's workflow copy");
  } finally { if (prev === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = prev; }
});

// Previously published pilot notices must not reappear after the public launch.
test("Legacy pilot notices are not rendered", { skip }, () => {
  const h = page("legacy-notice", { ...LIVE, pilot: { show: true, text: "MyAVSpace is in a limited pilot." } });
  assert.doesNotMatch(h, /data-testid="lp-pilot"|limited pilot/);
});
