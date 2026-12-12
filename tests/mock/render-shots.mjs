// Screenshots and layout/keyboard checks of the REAL FreelancerHome output (HTML produced by
// tests/unit/freelancer-home.render.test.mjs with React's server renderer; get it from CI's "RENDER-HTML" log lines or
// by running the test with RENDER_OUT set). The component HTML is placed inside the app shell markup (sidebar, top bar,
// header) and styled with the app's real stylesheets. The shell around it is static markup; the dashboard is real.
// Usage: node tests/mock/render-shots.mjs <rendered-html-dir> [outdir]   (needs Playwright + Chromium/Chrome)
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const IN = resolve(process.argv[2] ?? "shots/render");
const OUT = resolve(process.argv[3] ?? join(ROOT, "shots/freelancer-render"));
mkdirSync(OUT, { recursive: true });
const css = ["src/app/demo.css", "src/app/globals.css", "src/app/fhome.css"].map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");
const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style></head><body><div class="app">
<aside class="side"><div class="logo"><i></i>MyAVSpace <small>Pilot</small></div><nav class="nav"><a href="#">Notifications</a><a class="on" href="#">Home</a><a href="#">Messages</a><a href="#">My Schedule</a><a href="#">Invoices</a><a href="#">Profile</a></nav></aside>
<div><header class="top"><div class="logo mlogo"><i></i>MyAVSpace</div><span class="ptitle">Home</span><div class="who"><span class="av">JR</span><span class="nm"><b>Jordan Reyes</b><small>Freelancer</small></span></div></header>
<main><div class="head fh-head"><div><h1>Hi Jordan</h1><p class="sub">1 thing needs you</p></div></div>${body}</main></div></div></body></html>`;

const req = createRequire(import.meta.url);
let pw;
try { pw = req("playwright"); } catch { pw = req(process.env.PLAYWRIGHT_PATH ?? "/opt/node22/lib/node_modules/playwright"); }
const browser = await pw.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let fail = 0;
const ok = (c, m) => { if (!c || process.env.VERBOSE) console.log(`${c ? "PASS" : "FAIL"}: ${m}`); fail += c ? 0 : 1; };
let n = 0;
for (const f of readdirSync(IN).filter((x) => x.endsWith(".html")).sort()) {
  const name = basename(f, ".html");
  const file = join(OUT, `${name}.page.html`);
  writeFileSync(file, page(readFileSync(join(IN, f), "utf8")));
  for (const [vw, width] of [["phone", 390], ["tablet", 820], ["desktop", 1366]]) for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
    const p = await ctx.newPage();
    await p.goto("file://" + file);
    await p.evaluate((t) => document.documentElement.setAttribute("data-app-theme", t), theme);
    const r = await p.evaluate(() => {
      const de = document.documentElement;
      const overflowing = [...document.querySelectorAll(".fh *")].filter((e) => e.getBoundingClientRect().right > de.clientWidth + 1).map((e) => e.className || e.tagName).slice(0, 3);
      const radii = [...new Set([...document.querySelectorAll(".fh .box, .fh-tile, .fh .chip, .fh .btn, .fh .empty, .fh .flash, .fh-change, .fh-date")].map((e) => getComputedStyle(e).borderTopLeftRadius))];
      const blue = [...document.querySelectorAll(".fh a")].filter((e) => getComputedStyle(e).color === "rgb(0, 0, 238)").length;
      const cals = [...document.querySelectorAll(".fh-cal-box")].filter((e) => getComputedStyle(e).display !== "none");
      const calAfterOffers = cals.length === 1 && (cals[0].getBoundingClientRect().top > document.querySelector('[data-testid="pending-offers"]').getBoundingClientRect().top);
      const calTop = cals[0] ? Math.round(cals[0].getBoundingClientRect().top) : -1;
      const actTop = Math.round(document.querySelector('[data-testid="home-actions"]').getBoundingClientRect().top);
      return { cals: cals.length, calAfterOffers, calBeforeActions: calTop < actTop, overflow: de.scrollWidth - de.clientWidth, overflowing, radii, blue, links: document.querySelectorAll(".fh a").length };
    });
    const tag = `${name} ${vw} ${theme}`;
    ok(r.overflow <= 0 && r.overflowing.length === 0, `${tag}: no horizontal overflow (${r.overflow}px ${r.overflowing.join(",")})`);
    ok(r.radii.length === 1 && r.radii[0] === "4px", `${tag}: 4px corners (${r.radii.join(",")})`);
    ok(r.cals === 1, `${tag}: exactly one calendar displayed (${r.cals})`);
    if (vw === "phone") ok(r.calAfterOffers && r.calBeforeActions, `${tag}: calendar placed right after booking offers on phones`);
    ok(r.blue === 0, `${tag}: no default-blue links (${r.blue})`);
    // Keyboard: Tab through every dashboard link; each must receive focus with a visible outline.
    if (vw === "desktop") {
      await p.focus(".fh a");
      let seen = 0, visible = 0;
      for (let i = 0; i < r.links; i++) {
        const st = await p.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a);
          return { inFh: !!a.closest(".fh"), outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 }; });
        if (st.inFh) { seen++; if (st.outline) visible++; }
        await p.keyboard.press("Tab");
      }
      ok(seen === r.links && visible === seen, `${tag}: keyboard reaches all ${r.links} links with a visible focus outline (${visible}/${seen})`);
    }
    await p.screenshot({ path: join(OUT, `${name}-${vw}-${theme}.png`), fullPage: true });
    n++;
    await ctx.close();
  }
}
await browser.close();
console.log(`--- ${n} views, ${fail} failure(s); screenshots in ${OUT}`);
process.exit(fail ? 1 : 0);
