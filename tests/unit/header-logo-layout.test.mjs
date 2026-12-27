// Header logo in a real browser: the app's own CSS, the header markup from Shell.tsx and a normalized logo, measured
// at phone, tablet and desktop widths. Checks that the logo is centered, keeps its 275 x 150 shape, is clearly
// visible, never makes the header taller, and has no box behind it (the header's purple shows through around the logo).
// Needs Chrome (present on GitHub's Ubuntu runners; set CHROME_PATH elsewhere). Skipped when none is installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { decodePng, encodePng } from "../../src/lib/logo-check.ts";
import { checkHeaderLogoUpload } from "../../src/lib/header-logo.ts";

const CHROME = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
  .find((p) => p && existsSync(p));
const css = ["demo.css", "globals.css", "tokens.css", "typography.css", "platform-logo.css", "account-header.css"]
  .map((f) => readFileSync(new URL(`../../src/app/${f}`, import.meta.url), "utf8")).join("\n");
const logo = (() => {
  const d = decodePng(new Uint8Array(readFileSync(new URL("../../public/brand/logo-watermark-white.png", import.meta.url))));
  const r = checkHeaderLogoUpload(d); if (!r.ok) throw new Error(r.error);
  return "data:image/png;base64," + Buffer.from(encodePng(r.pixels)).toString("base64");
})();
const page = ({ headerHeight = 64, logoSize = 52, withLogo = true } = {}) => `<!doctype html><html lang="en"><head>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body>
<div class="app" style="--header-height:${headerHeight}px;--bottom-height:52px;--header-logo-size:${Math.min(logoSize, headerHeight - 8)}px;--sidebar-logo-size:55px">
<aside class="side"><nav class="nav"><a>Home</a></nav></aside><div>
<header class="top account-header">
${withLogo ? `<a href="/" class="account-header-logo" aria-label="Go to dashboard"><img class="custom-platform-header" src="${logo}" alt="MyAVSpace"></a>` : ""}
<span class="ptitle">Dashboard</span>
<div class="who"><span class="nm"><b>Alex Rivera</b><small>Producer</small></span><form><button class="so">Sign out</button></form></div>
</header><main>Content</main></div></div></body></html>`;

async function withChrome(fn) {
  const dir = mkdtempSync(join(tmpdir(), "hdr-logo-"));
  const proc = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0",
    `--user-data-dir=${dir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const wsUrl = await new Promise((ok, bad) => {
      let buf = ""; const t = setTimeout(() => bad(new Error("Chrome did not start")), 20000);
      proc.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(t); ok(m[1]); } });
    });
    const port = new URL(wsUrl).port;
    const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok) => ws.addEventListener("open", ok));
    let id = 0; const pending = new Map(), events = [];
    ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); else events.push(m); });
    const send = (method, params = {}) => new Promise((ok, bad) => { const n = ++id; pending.set(n, (m) => m.error ? bad(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id: n, method, params })); });
    await send("Page.enable");
    const load = async (html, width, height) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      const { frameTree } = await send("Page.getFrameTree");
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
      await send("Runtime.evaluate", { expression: "Promise.all([...document.images].map(i => i.decode().catch(() => {})))", awaitPromise: true });
    };
    const evalJson = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const shot = async () => { const d = decodePng(new Uint8Array(Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"))); assert.ok(d.ok); return d; };
    await fn({ load, evalJson, shot });
    ws.close();
  } finally {
    const exited = new Promise((ok) => proc.once("exit", ok)); proc.kill(); await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))]);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* temp profile; the OS cleans it */ }
  }
}

const MEASURE = `(() => { const h = document.querySelector(".account-header"), a = document.querySelector(".account-header-logo"),
  i = document.querySelector(".custom-platform-header"), r = (e) => e && e.getBoundingClientRect().toJSON(), cs = i && getComputedStyle(i);
  return { header: r(h), box: r(a), img: r(i), bg: cs && cs.backgroundColor, pad: cs && cs.padding, radius: cs && cs.borderRadius,
    headerBg: getComputedStyle(h).backgroundColor, natural: i && [i.naturalWidth, i.naturalHeight] }; })()`;

test("header logo layout at phone, tablet and desktop widths", { skip: CHROME ? false : "Chrome not installed" }, async () => {
  await withChrome(async ({ load, evalJson, shot }) => {
    for (const [w, h] of [[320, 640], [390, 844], [768, 1024], [1280, 800], [1920, 1080]]) {
      for (const cfg of [{ headerHeight: 64, logoSize: 52 }, { headerHeight: 48, logoSize: 52 }, { headerHeight: 96, logoSize: 80 }]) {
        const tag = `${w}px, header ${cfg.headerHeight}px`;
        await load(page({ ...cfg, withLogo: false }), w, h);
        const bare = await evalJson(MEASURE);
        await load(page(cfg), w, h);
        const m = await evalJson(MEASURE);
        assert.deepEqual(m.natural, [256, 140], tag);
        // The logo never makes the header taller.
        assert.ok(Math.abs(m.header.height - bare.header.height) < 0.5, `${tag}: header ${bare.header.height} -> ${m.header.height}`);
        assert.ok(m.header.height <= cfg.headerHeight + 0.5, `${tag}: header ${m.header.height}`);
        // Inside the header, centered horizontally and vertically.
        assert.ok(m.img.top >= m.header.top - 0.5 && m.img.bottom <= m.header.bottom + 0.5, `${tag}: vertical fit`);
        const hc = m.header.left + m.header.width / 2, ic = m.img.left + m.img.width / 2;
        assert.ok(Math.abs(hc - ic) <= 1.5, `${tag}: centered ${ic} vs ${hc}`);
        assert.ok(Math.abs((m.img.top + m.img.height / 2) - (m.header.top + m.header.height / 2)) <= 1.5, `${tag}: vertical centre`);
        // 275 x 150 shape kept, and big enough to read.
        assert.ok(Math.abs(m.img.width / m.img.height - 275 / 150) < 0.03, `${tag}: aspect ${m.img.width / m.img.height}`);
        assert.ok(m.img.height >= 32 && m.img.width >= 58, `${tag}: size ${m.img.width}x${m.img.height}`);
        // No box: transparent, no padding, square corners.
        assert.equal(m.bg, "rgba(0, 0, 0, 0)", tag); assert.equal(m.pad, "0px", tag); assert.equal(m.radius, "0px", tag);
        // And on screen: the header's own purple shows through most of the logo's area (a box would hide it), and
        // the logo itself is there (white pixels).
        const img = await shot(), bgc = m.headerBg.match(/\d+/g).map(Number);
        let purple = 0, white = 0, n = 0;
        for (let y = Math.ceil(m.img.top); y < Math.floor(m.img.bottom); y++) for (let x = Math.ceil(m.img.left); x < Math.floor(m.img.right); x++) {
          const o = (y * img.width + x) * 4, p = [img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]]; n++;
          if (p.every((v, c) => Math.abs(v - bgc[c]) <= 3)) purple++;
          if (p.every((v) => v >= 245)) white++;
        }
        assert.ok(purple / n >= 0.35, `${tag}: header purple shows through ${(100 * purple / n).toFixed(0)}% of the logo area`);
        assert.ok(white / n >= 0.1, `${tag}: white logo pixels ${(100 * white / n).toFixed(0)}%`);
      }
    }
  });
});
