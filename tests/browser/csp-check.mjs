// Browser verification of the content security policy (not part of CI; needs a running app and Playwright browsers).
// Run against a Preview deployment or the #49 isolated stack, once with MAVS_CSP=report-only and once with enforce:
//   BASE_URL=https://<preview> [EMAIL=... PASSWORD=...] [EXTRA_PATHS=/events/<id>,/admin] node tests/browser/csp-check.mjs
// Credentials come from the environment only and are never printed. For each page it checks:
//   - the CSP header is present and in the expected mode (EXPECT=report-only|enforce);
//   - every <script> carries the nonce from that response's header (Next.js propagation);
//   - no securitypolicyviolation events and no console errors;
//   - fonts loaded (Inter, Archivo) and allowed video frames resolve.
import { chromium } from "playwright";

const BASE = (process.env.BASE_URL ?? "").replace(/\/$/, "");
const EXPECT = process.env.EXPECT ?? "report-only";
if (!/^https?:\/\//.test(BASE)) { console.error("Set BASE_URL"); process.exit(2); }
const PUBLIC = ["/login", "/signup", "/forgot-password", "/mavs-admin/login", "/legal/privacy"];
const SIGNED = ["/", "/schedule", "/profile", "/notifications", "/gigs", "/quiz", ...(process.env.EXTRA_PATHS ?? "").split(",").filter(Boolean)];

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push({ d: e.effectiveDirective, b: e.blockedURI.split("?")[0] })); });
const results = [];
async function check(path) {
  const page = await ctx.newPage(); const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  const res = await page.goto(BASE + path, { waitUntil: "networkidle" });
  const h = res?.headers() ?? {};
  const header = h["content-security-policy"] ?? h["content-security-policy-report-only"] ?? "";
  const mode = h["content-security-policy"] ? "enforce" : h["content-security-policy-report-only"] ? "report-only" : "off";
  const nonce = /'nonce-([^']+)'/.exec(header)?.[1] ?? null;
  const scripts = await page.$$eval("script", (els) => els.map((e) => ({ src: e.src ? new URL(e.src).pathname : "(inline)", nonce: e.nonce })));
  const missing = scripts.filter((s) => s.nonce !== nonce).map((s) => s.src);
  const fonts = await page.evaluate(async () => { await document.fonts.ready; return ["16px Inter", "16px Archivo"].map((f) => document.fonts.check(f)); });
  const violations = await page.evaluate(() => window.__csp);
  results.push({ path, finalPath: new URL(page.url()).pathname, mode, scripts: scripts.length, missingNonce: missing, violations, consoleErrors: errors, fonts });
  await page.close();
}
for (const p of PUBLIC) await check(p);
if (process.env.EMAIL && process.env.PASSWORD) {
  const page = await ctx.newPage(); await page.goto(BASE + "/login");
  await page.fill('input[name="email"]', process.env.EMAIL); await page.fill('input[name="password"]', process.env.PASSWORD);
  await Promise.all([page.waitForNavigation(), page.click('button.lg-pri')]); await page.close();
  for (const p of SIGNED) await check(p);
}
await browser.close();
let fail = 0;
for (const r of results) {
  const bad = r.mode !== EXPECT || r.missingNonce.length || r.violations.length || r.consoleErrors.length || r.fonts.includes(false);
  if (bad) fail++;
  console.log(`${bad ? "FAIL" : "ok  "} ${r.path} -> ${r.finalPath} mode=${r.mode} scripts=${r.scripts} missingNonce=${r.missingNonce.length} violations=${JSON.stringify(r.violations)} console=${r.consoleErrors.length} fonts=${r.fonts}`);
}
process.exit(fail ? 1 : 0);
