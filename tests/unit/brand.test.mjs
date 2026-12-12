// Branding Phase B (ships off): WCAG math, TypeScript/SQL vector parity (the same vectors are checked against SQL in
// supabase/tests/local/brand_parity.sh), precedence, CSS safety, and the Settings colors section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ratio, derive, accentPasses, resolveAccent, accentCss, normHex } from "../../src/lib/contrast.ts";
import { fakeSupabase } from "./support/fake-supabase.mjs";

test("WCAG math: known pairs; brand passes both modes; yellow and near-white rejected; deterministic", () => {
  assert.equal(ratio("#000000", "#FFFFFF").toFixed(1), "21.0"); assert.equal(ratio("#777777", "#FFFFFF").toFixed(2), "4.48");
  assert.ok(accentPasses("#8208C9")); assert.ok(!accentPasses("#FFFF00")); assert.ok(!accentPasses("#FAFAFA"));
  assert.deepEqual(derive("#8208C9", "dark"), derive("#8208c9", "dark"));
  for (const m of ["light", "dark"]) { const d = derive("#1E88E5", m); assert.ok(ratio(d.on, d.accent) >= 4.5); }
});
test("vectors file matches the TypeScript implementation (regenerate if contrast.ts changes)", () => {
  const v = JSON.parse(readFileSync(new URL("../fixtures/contrast-vectors.json", import.meta.url), "utf8"));
  assert.ok(v.length >= 200);
  for (const x of v) { assert.deepEqual(derive(x.hex, "light"), x.light, x.hex); assert.deepEqual(derive(x.hex, "dark"), x.dark, x.hex); assert.equal(accentPasses(x.hex), x.passes, x.hex); }
});
test("precedence: off/brand -> brand; company only from the active company; personal -> personal, else company, else brand", () => {
  const P = "#1E88E5", C = "#2E7D32";
  assert.equal(resolveAccent({ on: false, source: "personal", personal: P, company: C }), null);
  assert.equal(resolveAccent({ on: true, source: "brand", personal: P, company: C }), null, "company can't override a brand choice");
  assert.equal(resolveAccent({ on: true, source: "company", personal: P, company: C }), C);
  assert.equal(resolveAccent({ on: true, source: "company", personal: P, company: null }), null, "personal workspace / no company color");
  assert.equal(resolveAccent({ on: true, source: "personal", personal: P, company: C }), P);
  assert.equal(resolveAccent({ on: true, source: "personal", personal: "#FFFF00", company: C }), C, "unreadable personal falls back");
  assert.equal(resolveAccent({ on: true, source: "personal", personal: null, company: "nope" }), null);
});
test("CSS: only derived hex values; dark selectors; injection input yields nothing", () => {
  const css = accentCss("#1E88E5");
  assert.match(css, /^\.app\[data-accent\]\{--accent:#[0-9A-F]{6};/); assert.match(css, /data-app-theme=dark/); assert.match(css, /prefers-color-scheme:dark/);
  assert.deepEqual([...css.matchAll(/:(#[^;}]+)/g)].every((m) => /^#[0-9A-F]{6}$/.test(m[1])), true);
  for (const bad of ["#1E88E5;}body{x", "red", "url(x)", "#FFF", "</style><script>"]) { assert.equal(normHex(bad), null); assert.equal(accentCss(bad), null); }
});

let render, AS, load, loadError = null;
try { ({ renderToStaticMarkup: render } = await import("react-dom/server")); ({ default: AS, loadAccentSettings: load } = await import("../../src/app/settings/AccentSettings.tsx")); } catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;
const ok = (d) => ({ data: d, error: null });
async function as(rpc, company, tables = {}) {
  const sb = fakeSupabase({ tables: { profiles: ok({ accent_source: "personal", accent_color: "#1E88E5" }), orgs: ok({ accent_color: "#2E7D32" }), ...tables }, rpc });
  const el = AS({ data: await load(sb, "u1", company) }); return el ? render(el) : "";
}
test("Settings colors: hidden when off or the check fails; personal form for all; company form for its admins only", { skip }, async () => {
  assert.equal(await as({ feature_on: ok(false) }, null), ""); assert.equal(await as({ feature_on: { data: null, error: { message: "x" } } }, null), "");
  const admin = await as({ feature_on: ok(true) }, { org_id: "o1", name: "Northwind", admin: true });
  assert.match(/<input[^>]*value="personal"[^>]*>/.exec(admin)?.[0] ?? "", /checked/); assert.match(admin, /data-testid="org-accent"/); assert.match(admin, /Northwind color/);
  assert.doesNotMatch(await as({ feature_on: ok(true) }, { org_id: "o1", name: "Northwind", admin: false }), /org-accent/);
  assert.match(await as({ feature_on: ok(true) }, null, { profiles: { data: null, error: { message: "x" } } }), /Couldn&#x27;t load your color settings/);
});
