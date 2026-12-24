// Real browser checks on the locally served app: every role signs in through the real login form on desktop, tablet
// and phone (light and dark), lands on its home without errors or sideways scrolling, and is refused on pages outside its
// role. Failure screenshots go to E2E_ARTIFACTS (fictional data only; URLs and text redacted in logs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { APP, redact, runPassword, skip, world } from "./lib.mjs";

const VIEWPORTS = { desktop: { width: 1366, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };
const SCHEMES = ["light", "dark"];
// Pages each role must NOT reach (redirected away or Not Found). Gear pages need sees_gear; admin needs a platform admin.
const REFUSED = { inhouseTech: ["/warehouse", "/rentals"], freelancer: ["/warehouse", "/mavs-admin"], planner: ["/warehouse", "/mavs-admin"], otherProduction: [] };
let W, browser;
const ART = process.env.E2E_ARTIFACTS ?? "e2e-artifacts";
before(async () => { if (skip) return; W = await world(); const { chromium } = await import("playwright"); browser = await chromium.launch(); mkdirSync(ART, { recursive: true }); });
after(async () => { await browser?.close(); });

async function signIn(role, vp, scheme) {
  const ctx = await browser.newContext({ ...VIEWPORTS[vp], colorScheme: scheme });
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => errors.push(redact(e.message)));
  await p.goto(`${APP}/login`);
  await p.getByTestId("login-email").fill(W.email[role]);
  await p.getByTestId("login-password").fill(runPassword());
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), p.getByTestId("login-submit").click()]);
  return { ctx, p, errors };
}
async function shot(p, name) { try { await p.screenshot({ path: join(ART, `${name}.png`), fullPage: true }); } catch {} }

for (const role of ["planner", "productionAdmin", "productionOffice", "laborDept", "warehouse", "inhouseTech", "laborProvider", "freelancer", "dualRole"]) {
  for (const vp of Object.keys(VIEWPORTS)) for (const scheme of SCHEMES) {
    test(`${role} home: ${vp} ${scheme}`, { skip }, async () => {
      const { ctx, p, errors } = await signIn(role, vp, scheme);
      try {
        await p.goto(`${APP}/`); await p.waitForLoadState("networkidle");
        assert.equal(await p.locator('[data-testid="load-error"]').count(), 0, "no load errors on home");
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 1, `no sideways scrolling (${overflow}px)`);
        assert.deepEqual(errors, [], "no page errors");
      } catch (e) { await shot(p, `${role}-${vp}-${scheme}`); throw e; } finally { await ctx.close(); }
    });
  }
}

for (const [role, paths] of Object.entries(REFUSED)) {
  test(`${role} is refused outside its role`, { skip }, async () => {
    const { ctx, p } = await signIn(role, "desktop", "light");
    try {
      for (const path of paths) {
        const r = await p.goto(`${APP}${path}`);
        const landed = new URL(p.url()).pathname;
        assert.ok(landed !== path || r?.status() === 404, `${role} must not open ${path} (landed on ${landed}, status ${r?.status()})`);
      }
      // Another company's show: never shown.
      const rivalEvent = role === "otherProduction" ? W.event.upcoming : W.event.other;
      const r = await p.goto(`${APP}/events/${rivalEvent}`);
      assert.ok(r?.status() === 404 || new URL(p.url()).pathname !== `/events/${rivalEvent}`, "rival company's show is not visible");
    } catch (e) { await shot(p, `${role}-refused`); throw e; } finally { await ctx.close(); }
  });
}
