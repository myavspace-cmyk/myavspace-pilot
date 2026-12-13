// Rendered typography QA (Chromium): the app's real stylesheets, desktop 1280 and mobile 390, light and dark.
// Checks computed font family/weight of titles, section headings, body, nav, buttons, inputs and tables, and that no
// sample overflows horizontally. Usage: node tests/mock/typography-check.mjs   (needs Playwright)
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const css = ["demo.css", "globals.css", "fhome.css", "fx.css", "phome.css", "pd.css", "typography.css", "landing/landing.css", "login/login.css"]
  .map((f) => { try { return readFileSync(join(ROOT, "src/app", f), "utf8"); } catch { return ""; } }).join("\n");
const req = createRequire(join(ROOT, "package.json"));
let pw; try { pw = req("playwright"); } catch { pw = req(process.env.PLAYWRIGHT_PATH ?? "/opt/node22/lib/node_modules/playwright"); }
const browser = await pw.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const body = `<div class="app"><header class="top"><span class="ptitle" data-t="head">Schedule</span></header>
<aside class="side"><nav class="nav" data-t="body"><a class="on" href="#">Home</a><a href="#">Schedule</a></nav></aside>
<main><div class="head"><h1 data-t="head">Harbor Tech Expo</h1></div><div class="box"><div class="bh"><h2 data-t="head">Crew</h2></div>
<p data-t="body">Body text with a long word Supercalifragilisticexpialidocious to test wrapping.</p><button class="btn pri" data-t="body">Save</button>
<input data-t="body" value="Field" /><table class="stack"><thead><tr><th data-t="body">Position</th></tr></thead><tbody><tr><td data-t="body">A1</td></tr></tbody></table></div></main></div>
<section class="lp"><h1 class="lp-h1" data-t="head">From the first quote</h1><h2 class="lp-h2" data-t="head">Built for every team</h2><div class="lp-role"><h3 data-t="head">Event planners</h3></div></section>
<div class="lg"><h1 class="lg-h1" data-t="head">Sign in</h1><label class="lg-label" data-t="body">Email</label></div>`;
let fails = 0, checks = 0;
for (const w of [1280, 390]) for (const mode of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  await page.setContent(`<!doctype html><html data-app-theme="${mode}"><head><style>${css}</style></head><body>${body}</body></html>`);
  const r = await page.evaluate(() => [...document.querySelectorAll("[data-t]")].map((el) => {
    const cs = getComputedStyle(el); return { t: el.dataset.t, tag: el.tagName + (el.className ? "." + el.className : ""), fam: cs.fontFamily, wt: cs.fontWeight };
  }).concat([{ t: "overflow", over: document.documentElement.scrollWidth > window.innerWidth + 1 }]));
  for (const x of r) {
    checks++;
    const bad = x.t === "head" ? !(x.fam.startsWith("Merriweather") && x.wt === "700") : x.t === "body" ? !x.fam.startsWith("Inter") : x.over;
    if (bad) { fails++; console.log(`FAIL ${w}px ${mode} ${x.t} ${x.tag ?? ""} ${x.fam ?? ""} ${x.wt ?? ""}`); }
  }
  await page.close();
}
await browser.close();
console.log(`${checks} checks, ${fails} failures`); process.exit(fails ? 1 : 0);
