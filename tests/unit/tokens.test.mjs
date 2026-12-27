// Unified Branding Phase A: WCAG 2.1 contrast of the brand tokens in light and dark mode, tokens file sanity, and a
// guard that the brand color is defined only in tokens.css (public pages with their own palette are allow-listed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tokens = readFileSync("src/app/tokens.css", "utf8");
// Surfaces from demo.css (--ld5 card, --ld4 panel, --ld0 page) and the tokens below.
const LIGHT = { card: "#ffffff", panel: "#efeff3", bg: "#f4f4f6", accent: "#8208C9", ink: "#8208C9", on: "#ffffff" };
const DARK = { card: "#17151f", panel: "#13111c", bg: "#0a090f", accent: "#9333ea", ink: "#c48af0", on: "#ffffff" };

test("contrast math matches known WCAG values", () => {
  assert.equal(ratio("#000000", "#ffffff").toFixed(1), "21.0"); assert.equal(ratio("#777777", "#ffffff").toFixed(2), "4.48");
});
for (const [mode, t] of [["light", LIGHT], ["dark", DARK]]) {
  test(`${mode}: purple text 4.5:1 on every surface; white on accent 4.5:1; accent UI 3:1 on surfaces`, () => {
    for (const s of ["card", "panel", "bg"]) {
      assert.ok(ratio(t.ink, t[s]) >= 4.5, `${mode} ink on ${s}: ${ratio(t.ink, t[s]).toFixed(2)}`);
      assert.ok(ratio(t.accent, t[s]) >= 3, `${mode} accent on ${s}: ${ratio(t.accent, t[s]).toFixed(2)}`);
    }
    assert.ok(ratio(t.on, t.accent) >= 4.5, `${mode} text on accent: ${ratio(t.on, t.accent).toFixed(2)}`);
  });
}
test("tokens.css defines the tested values (kept in step with this test)", () => {
  for (const v of ["--brand:#8208C9", "--brand-ink:#8208C9", "--accent:#9333ea", "--brand-ink:#c48af0", "--accent-on:#ffffff", "--r:4px"]) assert.ok(tokens.replace(/\s/g, "").includes(v), v);
  for (const v of ["--pri:var(--accent)", "--prit:var(--accent-ink)", "--r-btn:var(--r)"]) assert.ok(tokens.replace(/\s/g, "").includes(v), `${v} (old variables alias the tokens)`);
});
test("the brand color is defined only in tokens.css (outside allow-listed public pages)", () => {
  // BrandingEditor (company branding, #74): an <input type="color"> needs a literal default, not a CSS variable.
  const ALLOW = ["src/app/tokens.css", "src/app/landing/", "src/app/login/", "src/app/pro/", "src/app/team/BrandingEditor.tsx", "src/app/app-icons/", "src/app/manifest.webmanifest/"];
  const files = []; const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.(css|tsx?)$/.test(f) && files.push(p); }); walk("src/app");
  const hits = files.filter((f) => !ALLOW.some((a) => f.startsWith(a)))
    .filter((f) => /#8208c9/i.test(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  assert.deepEqual(hits, []);
});
