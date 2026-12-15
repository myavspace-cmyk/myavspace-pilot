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
const css = ["src/app/demo.css", "src/app/globals.css", "src/app/fhome.css", "src/app/fx.css", "src/app/phome.css", "src/app/pd.css", "src/app/tokens.css"].map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");
// Renders from the real Shell (name "shell-…") already contain the whole app frame: don't wrap them in the mock frame.
const full = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`;
const page = (body, isPage) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style></head><body><div class="app">
<aside class="side"><div class="logo"><i></i>MyAVSpace <small>Pilot</small></div><nav class="nav"><a href="#">Notifications</a><a class="on" href="#">Home</a><a href="#">Messages</a><a href="#">My Schedule</a><a href="#">Invoices</a><a href="#">Profile</a></nav></aside>
<div><header class="top"><div class="logo mlogo"><i></i>MyAVSpace</div><span class="ptitle">Home</span><div class="who"><span class="av">JR</span><span class="nm"><b>Jordan Reyes</b><small>Freelancer</small></span></div></header>
<main>${isPage ? "" : '<div class="head fh-head"><div><h1>Hi Jordan</h1><p class="sub">1 thing needs you</p></div></div>'}${body}</main></div></div></body></html>`;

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
  const isPage = /^(page|prod|homepage|prodpage|rolepage|shell)-/.test(name);
  writeFileSync(file, name.startsWith("shell-") ? full(readFileSync(join(IN, f), "utf8")) : page(readFileSync(join(IN, f), "utf8"), isPage));
  for (const [vw, width] of [["phone", 390], ["tablet", 820], ["desktop", 1366]]) for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
    const p = await ctx.newPage();
    await p.goto("file://" + file);
    await p.evaluate((t) => document.documentElement.setAttribute("data-app-theme", t), theme);
    const r = await p.evaluate((isPage) => {
      const S = isPage ? (document.querySelector(".ph") ? ".ph" : document.querySelector(".pd") ? ".pd" : ".fx") : ".fh";
      // Company members keep the existing (unbranded) page: nothing to check beyond "no fx wrapper".
      if (isPage && !document.querySelector(".fx, .ph, .pd")) return { noFx: true };
      const de = document.documentElement;
      const overflowing = [...document.querySelectorAll(`${S} *`)].filter((e) => e.getBoundingClientRect().right > de.clientWidth + 1).map((e) => e.className || e.tagName).slice(0, 3);
      const radii = [...new Set([...document.querySelectorAll(S === ".pd" ? ".pd .box, .pd .chip, .pd .btn, .pd .empty, .pd .flash, .pd .tabs a, .pd input:not([type=checkbox]):not([type=radio]), .pd select" : S === ".ph" ? ".ph .box, .ph .chip, .ph .btn, .ph .empty, .ph .flash, .ph-tile, .ph-date, .ph-links a, .ph-tools a" : isPage ? ".fx .box, .fx .chip, .fx .btn, .fx .empty, .fx .flash, .fx input:not([type=checkbox]):not([type=radio])" : ".fh .box, .fh-tile, .fh .chip, .fh .btn, .fh .empty, .fh .flash, .fh-change, .fh-date")].map((e) => getComputedStyle(e).borderTopLeftRadius))];
      const blue = [...document.querySelectorAll(`${S} a`)].filter((e) => getComputedStyle(e).color === "rgb(0, 0, 238)").length;
      if (isPage) return { overflow: de.scrollWidth - de.clientWidth, overflowing, radii, blue, links: [...document.querySelectorAll(`${S} a, ${S} button`)].filter((e) => e.getClientRects().length && !e.disabled).length, isPage };
      const cals = [...document.querySelectorAll(".fh-cal-box")].filter((e) => getComputedStyle(e).display !== "none");
      const calAfterOffers = cals.length === 1 && (cals[0].getBoundingClientRect().top > document.querySelector('[data-testid="pending-offers"]').getBoundingClientRect().top);
      const calTop = cals[0] ? Math.round(cals[0].getBoundingClientRect().top) : -1;
      const actTop = Math.round(document.querySelector('[data-testid="home-actions"]').getBoundingClientRect().top);
      // Only displayed links count: the calendar copy hidden at this width is (correctly) not focusable.
      const links = [...document.querySelectorAll(".fh a")].filter((e) => e.getClientRects().length).length;
      return { isPage: false, links, cals: cals.length, calAfterOffers, calBeforeActions: calTop < actTop, overflow: de.scrollWidth - de.clientWidth, overflowing, radii, blue };
    }, isPage);
    const tag = `${name} ${vw} ${theme}`;
    if (r.noFx) { ok(/company|homepage-(tech|dual|labor|planner)|rolepage-/.test(name), `${tag}: page without freelancer or production styling is an unchanged role view`); await p.screenshot({ path: join(OUT, `${name}-${vw}-${theme}.png`), fullPage: true }); n++; await ctx.close(); continue; }
    ok(r.overflow <= 0 && r.overflowing.length === 0, `${tag}: no horizontal overflow (${r.overflow}px ${r.overflowing.join(",")})`);
    ok(r.radii.length === 1 && r.radii[0] === "4px", `${tag}: 4px corners (${r.radii.join(",")})`);
    if (!r.isPage) ok(r.cals === 1, `${tag}: exactly one calendar displayed (${r.cals})`);
    if (vw === "phone" && !r.isPage) ok(r.calAfterOffers && r.calBeforeActions, `${tag}: calendar placed right after booking offers on phones`);
    ok(r.blue === 0, `${tag}: no default-blue links (${r.blue})`);
    // Keyboard: Tab through every dashboard link; each must receive focus with a visible outline.
    if (vw === "desktop" && r.links > 0) {
      await p.evaluate((sel) => [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length).focus(), isPage ? ".fx a, .fx button, .ph a, .ph button, .pd a, .pd button" : ".fh a");
      let seen = 0, visible = 0;
      for (let i = 0; i < r.links; i++) {
        const st = await p.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a);
          return { inFh: !!a.closest(".fh, .fx, .ph, .pd"), outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 }; });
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
