// Offline show-day access, end to end in real browser engines (isolated stack only). Runs when the pipeline starts
// the app with MAVS_FEATURES=offline_showday and MAVS_CSP=enforce and sets OFFLINE_E2E=1 (phase "on"); the shutdown
// test runs in a second phase with the app restarted with both off (OFFLINE_E2E_PHASE=shutdown).
// Engines: Chromium with Android (Pixel 7) emulation and WebKit with iOS (iPhone 14) emulation. These are engine-level
// checks; a short manual pass on a real Android phone (Chrome) and iPhone (Safari) is still listed in the README.
// Fictional data created through the same RPCs the app uses; credentials only from the environment.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, APP, runPassword, adminClient, withTz } from "./lib.mjs";

const PHASE = process.env.OFFLINE_E2E_PHASE ?? "on";
const skip = stackSkip || (process.env.OFFLINE_E2E !== "1" ? "offline E2E phase not enabled (OFFLINE_E2E=1)" : false);
let pw, W, A, shows = {};
const ENGINES = [["android-chrome", "chromium", "Pixel 7"], ["ios-safari", "webkit", "iPhone 14"]];
const today = (d = 0) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };

before(async () => {
  if (skip) return;
  pw = await import("playwright"); W = await world(); A = await adminClient();
  if (PHASE !== "on") return;
  // Two shows today/tomorrow with overlapping calls for the same freelancer, plus a call for freelancer2.
  const [P, PR, LA, F, F2] = await Promise.all(["planner", "productionAdmin", "laborProvider", "freelancer", "freelancer2"].map((k) => as(W.email[k])));
  const pilotToday = must(await A.rpc("pilot_today"), "pilot_today");
  for (const [key, name] of [["a", `E2E Offline A ${W.run}`], ["b", `E2E Offline B ${W.run}`]]) {
    const id = crypto.randomUUID();
    must(await A.from("events").insert(await withTz(A, { id, name, venue: "Hall O", city: "Chicago", start_date: pilotToday, end_date: pilotToday, planner_org: W.org.planner, production_org: W.org.production })), "event");
    const q = must(await PR.rpc("save_quote", { p_event: id, p_quote: null, p_title: "E2E", p_lines: [{ label: "Audio", qty: 1, rate: 100 }], p_tax: 0, p_valid: pilotToday, p_notes: "E2E", p_send: true }), "quote");
    must(await P.rpc("approve_quote", { p_quote: q }), "approve");
    must(await PR.rpc("create_staffing_request", { p_event: id, p_position: "A1 Audio Engineer", p_date: pilotToday, p_call: "07:00", p_hours: 10, p_headcount: 2 }), "position");
    const req = must(await PR.from("staffing_requests").select("id").eq("event_id", id).single(), "req").id;
    must(await PR.rpc("route_staffing", { p_request: req, p_labor_org: W.org.labor }), "route");
    const o1 = must(await LA.rpc("send_offer", { p_request: req, p_freelancer: F.uid, p_pay: 55 }), "offer");
    must(await F.rpc("respond_offer", { p_offer: o1, p_accept: true }), "accept");
    const o2 = must(await LA.rpc("send_offer", { p_request: req, p_freelancer: F2.uid, p_pay: 55 }), "offer2");
    must(await F2.rpc("respond_offer", { p_offer: o2, p_accept: true }), "accept2");
    shows[key] = { id, name, offer: o1 };
  }
});

async function browser(engine, device) {
  const b = await pw[engine].launch(); const ctx = await b.newContext({ ...pw.devices[device], baseURL: APP, serviceWorkers: "allow" });
  return { b, ctx };
}
async function signIn(page, who) {
  await page.goto("/login"); await page.fill('input[name="email"]', W.email[who]); await page.fill('input[name="password"]', runPassword());
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button.lg-pri")]);
}
async function saveAll(page) {
  await page.goto("/schedule?v=agenda");
  for (const btn of await page.locator('[data-testid="offline-saves"] button').all()) { await btn.click(); await page.getByText("Saved.").first().waitFor(); }
}
const stored = (page) => page.evaluate(() => new Promise((res) => { const r = indexedDB.open("mavs-offline", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => { const t = r.result.transaction("kv", "readonly").objectStore("kv").getAllKeys(); t.onsuccess = () => { r.result.close(); res(t.result.map(String)); }; }; }));
const offlineText = async (page) => { await page.goto("/offline/index.html"); await page.waitForTimeout(500); return page.locator("main").innerText(); };

for (const [label, engine, device] of ENGINES) {
  test(`${label}: save two overlapping shows, airplane mode, reconnect`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const page = await ctx.newPage();
    try {
      await signIn(page, "freelancer"); await saveAll(page);
      assert.deepEqual((await stored(page)).filter((k) => k.startsWith("snap:")).sort(), [`snap:${shows.a.id}`, `snap:${shows.b.id}`].sort());
      await page.goto("/offline/index.html"); await ctx.setOffline(true);                       // airplane mode
      const t = await offlineText(page);
      assert.match(t, new RegExp(shows.a.name)); assert.match(t, new RegExp(shows.b.name)); assert.match(t, /Offline copy as of/);
      assert.doesNotMatch(t, /\$|55|pay/i, "no pay offline");
      await ctx.setOffline(false); await page.reload(); assert.match(await page.locator("main").innerText(), /Offline copy as of/);
    } finally { await b.close(); }
  });

  test(`${label}: interrupted download stores nothing`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const page = await ctx.newPage();
    try {
      await signIn(page, "freelancer2");
      await page.route("**/api/offline/snapshot**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"v":1,"userId":' })); // cut mid-body
      await page.goto("/schedule?v=agenda"); await page.locator('[data-testid="offline-saves"] button').first().click();
      await page.getByText("Couldn't save an offline copy").waitFor();
      assert.deepEqual((await stored(page)).filter((k) => k.startsWith("snap:")), []);
      await page.unroute("**/api/offline/snapshot**");
      await page.route("**/api/offline/snapshot**", (r) => r.abort("connectionreset"));
      await page.locator('[data-testid="offline-saves"] button').first().click(); await page.getByText("Couldn't save an offline copy").waitFor();
      assert.deepEqual((await stored(page)).filter((k) => k.startsWith("snap:")), []);
    } finally { await b.close(); }
  });

  test(`${label}: phone numbers removed after 24 h, whole copy after expiry (coordinator)`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const page = await ctx.newPage();
    try {
      await page.clock.install({ time: new Date() });
      await signIn(page, "laborProvider"); await page.goto(`/events/${shows.a.id}/day`);
      await page.getByRole("button", { name: /Save for offline/ }).click(); await page.getByText("Saved.").waitFor();
      let t = await offlineText(page); assert.match(t, /\+?\d[\d\s-]{6,}/, "crew phones shown to the coordinator");
      await page.clock.fastForward("25:00:00"); t = await offlineText(page);
      assert.match(t, /Phone numbers were removed/); assert.doesNotMatch(t, /tel:/);
      await page.clock.fastForward("49:00:00"); t = await offlineText(page);
      assert.match(t, /No offline copy on this device/);
      assert.deepEqual((await stored(page)).filter((k) => k.startsWith("snap:")), [], "expired copy deleted from storage");
    } finally { await b.close(); }
  });

  test(`${label}: account switch and sign-out across tabs clear an open offline page`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const tabA = await ctx.newPage(), tabB = await ctx.newPage();
    try {
      await signIn(tabA, "freelancer"); await saveAll(tabA); await tabA.goto("/offline/index.html");
      assert.match(await tabA.locator("main").innerText(), new RegExp(shows.a.name));
      await tabB.goto("/"); await tabB.evaluate(() => { const f = document.createElement("form"); f.method = "post"; f.action = "/auth/signout"; document.body.append(f); f.requestSubmit(); });
      await tabB.waitForURL(/\/login/);
      await tabA.waitForFunction(() => !document.querySelector("#copies")?.children.length, null, { timeout: 5000 });
      await signIn(tabB, "freelancer2"); await tabB.goto("/");
      assert.deepEqual((await stored(tabB)).filter((k) => k.startsWith("snap:")), [], "previous account's copies gone");
    } finally { await b.close(); }
  });

  test(`${label}: revoked booking wiped on reconnect`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const page = await ctx.newPage();
    try {
      await signIn(page, "freelancer"); await saveAll(page);
      await ctx.setOffline(true); await page.goto("/offline/index.html");
      must(await A.from("offers").update({ status: "unavailable" }).eq("id", shows.b.offer), "revoke");      // crew removed from show B
      await ctx.setOffline(false); await page.evaluate(() => dispatchEvent(new Event("online"))); await page.waitForTimeout(1000);
      const t = await page.locator("main").innerText();
      assert.doesNotMatch(t, new RegExp(shows.b.name)); assert.match(t, new RegExp(shows.a.name));
    } finally { await b.close(); }
  });

  test(`${label}: service worker is scoped to /offline/ and caches only the shell`, { skip: skip || PHASE !== "on" }, async () => {
    const { b, ctx } = await browser(engine, device); const page = await ctx.newPage();
    try {
      await signIn(page, "freelancer"); await saveAll(page); await page.goto("/offline/index.html"); await page.waitForTimeout(1000);
      const r = await page.evaluate(async () => ({ scopes: (await navigator.serviceWorker.getRegistrations()).map((x) => new URL(x.scope).pathname),
        cached: (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((q) => new URL(q.url).pathname)))).flat().sort() }));
      assert.deepEqual(r.scopes, ["/offline/"]);
      assert.deepEqual(r.cached, ["/offline/app.mjs", "/offline/core.mjs", "/offline/index.html", "/offline/styles.css"]);
    } finally { await b.close(); }
  });
}

// Phase "shutdown": the app was restarted with offline access off. Any page visit purges the device.
test("feature shutdown purges devices: database, shell caches and worker removed on the next visit", { skip: skip || PHASE !== "shutdown" }, async () => {
  const { b, ctx } = await browser("chromium", "Pixel 7"); const page = await ctx.newPage();
  try {
    await page.goto("/offline/index.html");                                                    // seed a device state as if saved earlier
    await page.evaluate(async () => { await new Promise((res) => { const r = indexedDB.open("mavs-offline", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").put("u1", "owner"); t.oncomplete = () => { r.result.close(); res(); }; }; });
      await navigator.serviceWorker.register("/offline/sw.js", { scope: "/offline/" }); await (await caches.open("offline-shell-v1")).put("/offline/index.html", new Response("x")); });
    await page.goto("/login"); await page.waitForTimeout(1500);
    const r = await page.evaluate(async () => ({ dbs: (await indexedDB.databases?.())?.map((d) => d.name) ?? null,
      scopes: (await navigator.serviceWorker.getRegistrations()).map((x) => new URL(x.scope).pathname), caches: await caches.keys() }));
    if (r.dbs) assert.ok(!r.dbs.includes("mavs-offline"));
    assert.deepEqual(r.scopes.filter((s) => s.startsWith("/offline/")), []); assert.deepEqual(r.caches.filter((k) => k.startsWith("offline-shell")), []);
    const s = await page.request.get("/api/offline/snapshot?event=00000000-0000-0000-0000-000000000000"); assert.equal(s.status(), 404);
  } finally { await b.close(); }
});

after(async () => { /* fictional run data stays with the throwaway stack */ });
