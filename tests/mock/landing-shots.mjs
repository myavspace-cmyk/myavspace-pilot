// Landing page QA on HTML rendered by the real Landing component (tests/unit/landing.render.test.mjs in CI, RENDER-HTML
// output). Uses the real landing.css and /public images, at 390/820/1366 px. Checks: no horizontal overflow, 4px corners on
// the new panels and buttons, every image has alt text, keyboard focus is visible on every link, headings in order.
// Usage: CHROME_PATH=... node tests/mock/landing-shots.mjs <rendered-dir> <out-dir>
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const pw = await import(process.env.PLAYWRIGHT ?? "/opt/node22/lib/node_modules/playwright/index.mjs");
const [IN, OUT] = process.argv.slice(2); mkdirSync(OUT, { recursive: true });
const css = ["landing.css", "landing-vision.css"].map((f) => { try { return readFileSync(`src/app/landing/${f}`, "utf8"); } catch { return ""; } }).join("\n");
const base = pathToFileURL(resolve("public")).href + "/";
const b = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH });
let fails = 0, n = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL: " + m); } };
for (const f of readdirSync(IN).filter((x) => x.endsWith(".html")).sort()) {
  const name = f.replace(/\.html$/, "");
  const html = readFileSync(join(IN, f), "utf8").replaceAll('src="/', 'src="./').replaceAll('href="/brand', 'href="./brand')
    .replace(/(srcset|srcSet)="([^"]*)"/g, (_, k, v) => `${k}="${v.replace(/(^|,\s*)\//g, "$1./")}"`); // srcset too, or photos show as broken
  const file = join(OUT, `${name}.page.html`);
  writeFileSync(file, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${base}"><style>body{margin:0}${css}</style></head><body>${html}</body></html>`);
  for (const [vw, width] of [["phone", 390], ["tablet", 820], ["desktop", 1366]]) {
    const ctx = await b.newContext({ viewport: { width, height: 900 } }); const p = await ctx.newPage();
    await p.goto(pathToFileURL(file).href); await p.waitForTimeout(150);
    const r = await p.evaluate(() => {
      const de = document.documentElement;
      const over = [...document.querySelectorAll(".lp *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > de.clientWidth + 1 && !e.closest(".lp-bg,.lp-stage,.lp-eco"); }).map((e) => e.className || e.tagName).slice(0, 3);
      const radii = [...new Set([...document.querySelectorAll(".lp-btn, .lp-role, .lp-flow li, .lp-example, .lp-ex-dot, .lp-flow-n, .lp-soon, .lp-now, .lp-pillar, .lp-diff li, .lp-future li, .lp-four li")].map((e) => getComputedStyle(e).borderTopLeftRadius))];
      const noAlt = [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).length;
      const hs = [...document.querySelectorAll("h1,h2,h3")].map((h) => +h.tagName[1]);
      const jump = hs.some((x, i) => i && x > hs[i - 1] + 1);
      const h1 = document.querySelector(".lp-h1")?.getBoundingClientRect(), ex = document.querySelector(".lp-example")?.getBoundingClientRect();
      const overlap = !!(h1 && ex && ex.width && h1.right > ex.left + 1 && h1.bottom > ex.top && h1.top < ex.bottom);
      return { overlap, overflow: de.scrollWidth - de.clientWidth, over, radii, noAlt, h1: hs.filter((x) => x === 1).length, jump, links: [...document.querySelectorAll(".lp a")].filter((a) => a.getClientRects().length).length };
    });
    const tag = `${name} ${vw}`;
    ok(r.overflow <= 0 && !r.over.length, `${tag}: no horizontal overflow (${r.overflow}px ${r.over.join(",")})`);
    ok(!r.overlap, `${tag}: headline does not overlap the example panel`);
    ok(r.radii.every((x) => x === "4px"), `${tag}: 4px corners (${r.radii.join(",")})`);
    ok(r.noAlt === 0, `${tag}: every image has alt (${r.noAlt} missing)`);
    ok(r.h1 === 1 && !r.jump, `${tag}: one h1, no skipped heading levels`);
    if (vw === "desktop") {
      await p.evaluate(() => document.querySelector(".lp a").focus());
      let seen = 0, vis = 0;
      for (let i = 0; i < r.links; i++) {
        const s = await p.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { in: !!a.closest(".lp"), o: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 }; });
        if (s.in) { seen++; if (s.o) vis++; } await p.keyboard.press("Tab");
      }
      ok(seen === r.links && vis === seen, `${tag}: keyboard reaches all ${r.links} links with a visible outline (${vis}/${seen})`);
    }
    await p.screenshot({ path: join(OUT, `${name}-${vw}.png`), fullPage: true }); n++; await ctx.close();
  }
}
await b.close();
console.log(`--- ${n} views, ${fails} failure(s); screenshots in ${OUT}`); process.exit(fails ? 1 : 0);
