// Real-surface contrast QA for custom accents (Branding Phase B): renders app markup with the app's REAL stylesheets
// plus the CSS the Shell would inject (accentCss), in light and dark mode, and measures computed colors in Chromium.
// Text: 4.5:1 against the element's actual background. UI shapes (button fill, active markers, focus ring): 3:1
// against the surface behind them. Usage: node tests/mock/accent-contrast.mjs [out.json]   (needs Playwright)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { accentCss, accentPasses } = await import(join(ROOT, "src/lib/contrast.ts"));
const css = ["demo.css", "globals.css", "fhome.css", "fx.css", "phome.css", "pd.css", "tokens.css"].map((f) => readFileSync(join(ROOT, "src/app", f), "utf8")).join("\n");
const vectors = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/contrast-vectors.json"), "utf8"));
const colors = [null, ...vectors.filter((v) => v.passes).map((v) => v.hex)];   // null = brand (no override)
const req = createRequire(join(ROOT, "package.json"));
let pw; try { pw = req("playwright"); } catch { pw = req(process.env.PLAYWRIGHT_PATH ?? "/opt/node22/lib/node_modules/playwright"); }
const browser = await pw.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
// Representative accent uses (selectors taken from the stylesheets): each probe says what to measure.
const body = `<div class="app" data-accent=""><aside class="side"><nav class="nav"><a href="#" class="on" data-p="text:nav-active">Home <span class="bdg" data-p="text:nav-badge">3</span></a><a href="#">Schedule</a></nav></aside>
<main><div class="box"><div class="bh"><h2>Section</h2></div>
<button class="btn pri" data-p="text:primary-button,ui:primary-button-fill">Save</button>
<button class="linkbtn" data-p="text:link-button">Change</button>
<p>Read the <a href="#x" data-p="text:inline-link">details</a>.</p>
<span class="chip sg-sys" data-p="text:system-chip">System</span>
<div class="fchips"><button class="on" data-p="text:filter-chip-on">This week</button></div>
<input id="f" data-p="focus:focus-ring" value="focus me" /></div></main></div>`;
const results = [];
for (const hex of colors) for (const mode of ["light", "dark"]) {
  const extra = hex ? accentCss(hex) : "";
  await page.setContent(`<!doctype html><html data-app-theme="${mode}"><head><style>${css}</style><style>${extra}</style></head><body>${body}</body></html>`);
  await page.evaluate(() => document.getElementById("f").focus({ focusVisible: true }));
  const r = await page.evaluate(() => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const opaqueBg = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== "none") return { img: true }; const c = rgb(cs.backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.99)) return { c }; } return { c: [255, 255, 255] }; };
    const out = [];
    for (const el of document.querySelectorAll("[data-p]")) for (const probe of el.dataset.p.split(",")) {
      const [kind, name] = probe.split(":"); const cs = getComputedStyle(el);
      if (kind === "text") { const bg = opaqueBg(el); out.push({ name, kind, need: 4.5, ratio: bg.img ? null : ratio(rgb(cs.color), bg.c) }); }
      if (kind === "ui") { const behind = opaqueBg(el.parentElement); out.push({ name, kind, need: 3, ratio: behind.img ? null : ratio(rgb(cs.backgroundColor), behind.c) }); }
      if (kind === "focus") { const behind = opaqueBg(el.parentElement);
        out.push({ name, kind, need: 3, ratio: !el.matches(":focus-visible") ? null : cs.outlineStyle === "none" ? 0 : ratio(rgb(cs.outlineColor), behind.c) }); }
    }
    return out;
  });
  for (const x of r) results.push({ hex: hex ?? "brand", mode, ...x });
}
await browser.close();
const fails = results.filter((x) => x.ratio !== null && x.ratio < x.need);
const unmeasured = results.filter((x) => x.ratio === null);
const byProbe = {};
for (const x of results) { const k = `${x.mode} ${x.name}`; const m = byProbe[k] ?? { min: Infinity, hex: "" }; if (x.ratio !== null && x.ratio < m.min) byProbe[k] = { min: +x.ratio.toFixed(2), hex: x.hex, need: x.need }; else byProbe[k] ??= m; }
const summary = { colors: colors.length, checks: results.length, fails: fails.length, unmeasured: unmeasured.length, worstByProbe: byProbe, failures: fails.slice(0, 40) };
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ colors: summary.colors, checks: summary.checks, fails: summary.fails, unmeasured: summary.unmeasured }));
for (const [k, v] of Object.entries(byProbe)) console.log(`${k.padEnd(34)} worst ${v.min} (need ${v.need}) ${v.hex}`);
process.exit(fails.length ? 1 : 0);
