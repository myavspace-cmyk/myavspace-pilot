// Company branding: renders the REAL Shell (src/app/Shell.tsx, not the page-test stub) for each account type with the
// company_branding switch on, against fake Supabase data. In GitHub Actions each render is printed as a RENDER-HTML
// line so the desktop and mobile screenshots in docs/screenshots/company-branding/ come from CI output, not from mocks.
// Only "@/app/Shell" is stubbed for page tests, so the relative import below loads the real component.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let renderStream, h, Shell, loadError = null;
try {
  ({ renderToReadableStream: renderStream } = await import("react-dom/server"));
  ({ createElement: h } = await import("react"));
  Shell = (await import("../../src/app/Shell.tsx")).default;
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const D = "a0000000-0000-4000-8000-00000000000d", E = "a0000000-0000-4000-8000-00000000000e";
const A = "a0000000-0000-4000-8000-00000000000a", B = "a0000000-0000-4000-8000-00000000000b";
const mem = (org_id, name, kind, role = "member") => ({ org_id, role, orgs: { id: org_id, name, kind } });
// get_org_branding answers with one row (members only, while branding is on in the database); logo_version 3 = a logo.
const row = (org_id, primary_color, slogan, logo = true) => ok([{ org_id, primary_color, slogan, has_logo: logo, logo_version: logo ? 3 : 0, version: 5 }]);
const ADMIN = ok([{ role: "super_admin", state: "ok", permissions: ["accounts", "billing", "support", "moderation"] }]);

// A page body that shows the semantic colours next to the brand colour, so the screenshots prove they stay put.
const body = () => h("div", { className: "card", style: { padding: 16 } },
  h("h1", null, "This week"),
  h("p", null, h("button", { className: "btn pri" }, "Primary action"), " ", h("a", { href: "#", style: { color: "var(--prit)" } }, "Brand-coloured link")),
  h("p", null, ...["confirmed", "sent", "declined", "draft"].map((s) => h("span", { key: s, className: `chip ${{ confirmed: "green", sent: "amber", declined: "red", draft: "" }[s]}`, style: { marginRight: 6 } }, s === "sent" ? "pending" : s === "draft" ? "cancelled" : s))),
  h("div", { className: "flash ok" }, "Saved."), h("div", { className: "flash err", style: { marginTop: 6 } }, "Something went wrong (error colour)."));

const SCENARIOS = {
  "flag-off":            { on: false, who: [mem(D, "Test Productions", "production", "admin")], active: "/", branding: row(D, "#0e7490", "Sound you can feel") },
  "freelancer":          { who: [], active: "/" },
  "production-admin":    { who: [mem(D, "Test Productions", "production", "admin")], active: "/", branding: row(D, "#0e7490", "Sound you can feel") },
  "themed-logo": { who: [mem(D, "Test Productions", "production", "admin")], active: "/", branding: row(D, "#0e7490", null), themes: ok([{ org_id: D, primary_color: "#0e7490", slogan: null, has_logo: true, logo_version: 3, has_dark_logo: true, dark_logo_version: 5, version: 5 }]) },
  "production-tech":     { who: [mem(D, "Test Productions", "production")], active: "/schedule", branding: row(D, "#0e7490", "Sound you can feel") },
  "labor-no-logo":       { who: [mem(B, "Test Labor", "labor", "admin")], active: "/", branding: row(B, "#c2410c", "Crews on call", false) },
  "planner":             { who: [mem(A, "Test Planning", "planner", "admin")], active: "/", branding: row(A, "#be185d", null) },
  "company-no-settings": { who: [mem(E, "Rival", "production", "admin")], active: "/", branding: ok([]) },
  "light-colour":        { who: [mem(D, "Test Productions", "production", "admin")], active: "/", branding: row(D, "#fde047", "Bright on purpose") },
  "multi-company":       { who: [mem(D, "Test Productions", "production"), mem(E, "Rival", "production", "admin")], active: "/", branding: row(D, "#0e7490", "x") },
  "mavs-admin-area":     { who: [mem(D, "Test Productions", "production")], admin: true, active: "/admin", branding: row(D, "#0e7490", "Sound you can feel") },
  "mavs-admin-elsewhere":{ who: [mem(D, "Test Productions", "production")], admin: true, active: "/", branding: row(D, "#0e7490", "Sound you can feel") },
  "super-admin-workspace": { who: [], admin: true, freelancer: false, active: "/" },
};

async function shell(name) {
  const s = SCENARIOS[name];
  const prev = process.env.MAVS_FEATURES;
  if (s.on !== false) process.env.MAVS_FEATURES = "company_branding"; else delete process.env.MAVS_FEATURES;
  const sb = fakeSupabase({ user: { id: "u1" }, tables: { profiles: ok({ role_title: null }), user_positions: ok(null), notifications: { data: null, count: 2, error: null } },
    rpc: { my_admin: s.admin ? ADMIN : ok([]), my_features_off: ok([]), content_live: ok([]), action_items: ok([]), sees_gear: ok(false), get_org_branding: s.branding ?? ok([]), get_org_branding_themes: s.themes ?? { data: null, error: null } } });
  const isFreelancer = s.freelancer ?? s.who.length === 0;
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "jordan@example.com" }, profile: { id: "u1", full_name: "Jordan Reyes" }, memberships: s.who, isFreelancer };
  try {
    const el = await Shell({ name: "Jordan Reyes", memberships: s.who, isFreelancer, active: s.active, title: s.active === "/admin" ? "MAVS Admin" : "Home", fx: isFreelancer, children: body() });
    const stream = await renderStream(el);
    await stream.allReady;
    const out = await new Response(stream).text();
    if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML brand-${name} ${Buffer.from(out).toString("base64")}`);
    if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `brand-${name}.html`), out); }
    return { out, calls: sb.calls };
  } finally { if (prev === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = prev; }
}

test("switch off: company name remains visible, no branding query", { skip }, async () => {
  const { out, calls } = await shell("flag-off");
  assert.match(out, /data-brand="company"/);
  assert.match(out, /header-brand-name">Test Productions/);
  assert.doesNotMatch(out, /logo-watermark/);
  assert.ok(!calls.some((c) => c[0] === "rpc" && c[1] === "get_org_branding"), "nothing read while off");
});
test("verified Super Admin without a company sees the platform mark", { skip }, async () => {
  const { out } = await shell("super-admin-workspace");
  assert.match(out, /logo-watermark-white/);
  assert.match(out, /data-brand-kind="platform"/);
});
test("freelancers and verified Super Admins in admin see the platform logo", { skip }, async () => {
  for (const n of ["freelancer", "multi-company", "mavs-admin-area"]) {
    const { out, calls } = await shell(n);
    assert.match(out, /data-brand="platform"/, n);
    assert.match(out, /logo-watermark-white/, n);
    assert.doesNotMatch(out, /class="header-brand-name">Workspace/, n);
    assert.doesNotMatch(out, /data-testid="brand-style"/, n);
    assert.ok(!calls.some((c) => c[0] === "rpc" && c[1] === "get_org_branding"), `${n}: no company branding read`);
  }
});
test("side menu and mobile drawer use the platform mark for platform branding", { skip }, async () => {
  for (const n of ["freelancer", "multi-company", "super-admin-workspace"]) {
    const { out } = await shell(n);
    for (const location of ["side", "drawer"]) {
      const mark = new RegExp(`data-testid="brand-${location}" data-brand-kind="platform"[^]*?logo-watermark-dark`);
      assert.match(out, mark, `${n}: ${location}`);
    }
    assert.doesNotMatch(out, /class="brand-name">Workspace/, n);
  }
});
test("one company: its name, slogan, logo and colour, for admins and technicians alike", { skip }, async () => {
  for (const n of ["production-admin", "production-tech"]) {
    const { out, calls } = await shell(n);
    assert.match(out, new RegExp(`data-brand="company" data-brand-org="${D}"`), n);
    assert.match(out, /Test Productions/); assert.match(out, /Sound you can feel/);
    assert.match(out, /data-testid="brand-style"/); assert.match(out, /#0e7490/);
    assert.ok(calls.some((c) => c[0] === "rpc" && c[1] === "get_org_branding" && c[2].p_org === D), "branding asked for this company only");
    assert.match(out, new RegExp(`<img class="brand-img" src="/api/company-logo/${D}\\?v=3"`), "logo from this app's own checked route");
    assert.ok(!calls.some((c) => c[0] === "storage"), "no Storage and no signed URL");
  }
});
test("a MAVS administrator outside the admin area sees their own company's branding", { skip }, async () => {
  const { out } = await shell("mavs-admin-elsewhere");
  assert.match(out, /data-brand="company"/);
});
test("companies without a logo show their company name", { skip }, async () => {
  const labor = (await shell("labor-no-logo")).out;
  assert.match(labor, /Test Labor/); assert.doesNotMatch(labor, /logo-watermark/);
  const r = await shell("company-no-settings");
  assert.match(r.out, /data-brand="company"/); assert.match(r.out, /Rival/); assert.doesNotMatch(r.out, /data-testid="brand-style"/);
});
test("dashboard watermark appears only when the header uses company branding", { skip }, async () => {
  const platform = new Set(["freelancer", "multi-company", "mavs-admin-area", "super-admin-workspace"]);
  for (const [n, scenario] of Object.entries(SCENARIOS)) {
    const { out } = await shell(n);
    const expected = scenario.active === "/" && !platform.has(n);
    assert.equal((out.match(/data-testid="watermark"/g) || []).length, expected ? 1 : 0, n);
    assert.equal(/class="account-header-logo company-mark"/.test(out), !platform.has(n), `${n}: only a company mark is hidden on desktop`);
    assert.doesNotMatch(out, /class="ptitle"/, `${n}: no page name in the header`);
  }
});
test("render every scenario (CI prints them for the screenshots)", { skip }, async () => {
  for (const n of Object.keys(SCENARIOS)) await shell(n);
});

test("company light and dark logos use the same organization", { skip }, async () => {
  const { out, calls } = await shell("themed-logo");
  assert.ok(out.includes(`/api/company-logo/${D}?v=3`));
  assert.ok(out.includes(`/api/company-logo/${D}?v=5&amp;theme=dark`));
  assert.ok(!out.includes(`/api/company-logo/${E}`));
  assert.ok(calls.some(c => c[0] === "rpc" && c[1] === "get_org_branding_themes" && c[2].p_org === D));
});
