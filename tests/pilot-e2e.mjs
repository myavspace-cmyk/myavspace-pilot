// Two-session pilot check against a deployed URL.
// BASE_URL, SUPABASE_URL, SUPABASE_KEY and PILOT_PW come from the environment.
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.env.BASE_URL.replace(/\/$/, "");
const PW = process.env.PILOT_PW;
const SHOW = process.env.SHOW || "Northwind Partner Summit";
const PAY = "57.50";
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " | " + detail : ""}`); };

const browser = await chromium.launch({ args: ["--no-sandbox"] });
async function session(email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.click("summary");
  const f = page.locator("details form");
  await f.locator("input[name=email]").fill(email);
  await f.locator("input[name=password]").fill(PW);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), f.locator("button").click()]);
  return { ctx, page };
}
async function openShow(page) {
  await page.goto(`${BASE}/`);
  await page.locator("[data-testid=event-card]", { hasText: SHOW }).click();
  await page.waitForSelector("[data-testid=event-name]");
  return page.url();
}
const shot = (page, n) => page.screenshot({ path: `shots/${n}.png`, fullPage: true });

try {
  // 0. Anonymous visitors are sent to sign-in; there is no sign-up form.
  const anon = await browser.newContext(); const ap = await anon.newPage();
  await ap.goto(`${BASE}/`); check("Signed-out visitor is sent to sign-in", ap.url().includes("/login"));
  check("No public sign-up on the sign-in page", !/sign up|create account|register/i.test(await ap.innerText("body")));
  await shot(ap, "00-login");

  // 1. Planner approves the quote.
  const planner = await session("planner.avery@example.com");
  const eventUrl = await openShow(planner.page);
  const eventId = eventUrl.split("/events/")[1].split("?")[0];
  await planner.page.click("[data-testid=approve-quote]");
  await planner.page.waitForSelector("text=Quote approved");
  check("Planner approves the quote", (await planner.page.innerText("[data-testid=quote-status]")).toLowerCase() === "approved");
  await shot(planner.page, "01-planner-approved");

  // 2. Production routes staffing to the labor company (separate browser session).
  const prod = await session("production.riley@example.com");
  await openShow(prod.page);
  const row = prod.page.locator("[data-testid=staffing-row]", { hasText: "A1 Audio Engineer" });
  await row.locator("[data-testid=labor-select]").selectOption({ label: process.env.LABOR || "Coastline Crew Co" });
  await row.locator("[data-testid=route-staffing]").click();
  await prod.page.waitForSelector("text=Staffing routed");
  check("Production routes staffing to the labor company",
    (await prod.page.locator("[data-testid=staffing-row]", { hasText: "A1 Audio Engineer" }).locator("[data-testid=staffing-status]").innerText()).toLowerCase() === "routed");
  // Production uploads a show file for the access checks.
  await prod.page.setInputFiles("input[type=file]", { name: "northwind-stage-plot.txt", mimeType: "text/plain", buffer: Buffer.from("Fictional stage plot for the pilot") });
  await prod.page.click("text=Upload"); await prod.page.waitForSelector("text=Uploaded northwind-stage-plot.txt");
  await shot(prod.page, "02-production-routed");

  // 3. Labor sends a booking offer.
  const labor = await session("labor.taylor@example.com");
  await openShow(labor.page);
  const lrow = labor.page.locator("[data-testid=staffing-row]", { hasText: "A1 Audio Engineer" });
  await lrow.locator("[data-testid=freelancer-select]").selectOption({ label: "Jordan Reyes" });
  await lrow.locator("[data-testid=pay-input]").fill(PAY);
  await lrow.locator("[data-testid=send-offer]").click();
  await labor.page.waitForSelector("text=Booking offer sent");
  check("Labor sends a booking offer", /Jordan Reyes.*\$57\.50.*sent/is.test(await labor.page.innerText("[data-testid=offer-row]")));
  await shot(labor.page, "03-labor-offer-sent");

  // 4. Freelancer confirms.
  const tech = await session("tech.jordan@example.com");
  await tech.page.goto(`${BASE}/schedule?v=agenda`);
  const item = tech.page.locator("[data-testid=calendar-item]", { hasText: SHOW });
  check("Freelancer sees the offer with their rate", /\$57\.50/.test(await item.innerText()));
  await item.locator("[data-testid=confirm-offer]").click();
  await tech.page.waitForSelector("text=Booking confirmed");
  await tech.page.reload();
  const calStatus = await tech.page.locator("[data-testid=calendar-item]", { hasText: SHOW }).locator("[data-testid=calendar-status]").innerText();
  check("Confirmation is on the freelancer's calendar after refresh", calStatus.toLowerCase() === "confirmed", calStatus);
  await shot(tech.page, "04-freelancer-calendar");

  // 5. Roster shows the confirmation after refresh, from other sessions.
  for (const [who, s] of [["Labor", labor], ["Production", prod], ["Planner", planner]]) {
    await s.page.goto(`${BASE}/events/${eventId}`); await s.page.reload();
    const r = s.page.locator("[data-testid=roster-row]", { hasText: "Jordan Reyes" });
    check(`${who} sees Jordan Reyes confirmed on the show roster after refresh`, (await r.count()) === 1 && /confirmed/i.test(await r.innerText()));
  }
  await shot(planner.page, "05-planner-roster");

  // 6. Planner cannot see freelancer pay (page and data).
  const ptxt = await planner.page.innerText("body");
  check("Planner page shows no freelancer pay", !ptxt.includes("57.50") && !/pay \$|\/h\b/i.test(ptxt));
  const ptxtProd = await prod.page.innerText("body");
  check("Production page shows no freelancer pay", !ptxtProd.includes("57.50"));

  // 7. Unrelated accounts cannot open the show or its files.
  const outsider = await session("outsider.casey@example.com");
  const shows = await outsider.page.innerText("body");
  check("Unrelated planner does not see the show in their list", !shows.includes(SHOW));
  const resp = await outsider.page.goto(`${BASE}/events/${eventId}`);
  check("Unrelated planner gets Not found on the show URL", resp.status() === 404 && !(await outsider.page.innerText("body")).includes(SHOW), `HTTP ${resp.status()}`);
  await shot(outsider.page, "06-outsider-blocked");
  const otherTech = await session("tech.sam@example.com");
  const r2 = await otherTech.page.goto(`${BASE}/events/${eventId}`);
  check("Freelancer without a booking gets Not found on the show URL", r2.status() === 404, `HTTP ${r2.status()}`);

  // 8. Direct data checks with each account's own sign-in (what the browser could request itself).
  async function asUser(email) {
    const c = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, { auth: { persistSession: false } });
    const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw error; return c;
  }
  const cPlanner = await asUser("planner.avery@example.com");
  const pay1 = await cPlanner.from("offer_pay").select("*");
  const off1 = await cPlanner.from("offers").select("*");
  check("Planner data access: no pay rows, no offer rows", (pay1.data ?? []).length === 0 && (off1.data ?? []).length === 0, `pay=${pay1.data?.length} offers=${off1.data?.length}`);
  const cProd = await asUser("production.riley@example.com");
  const pay2 = await cProd.from("offer_pay").select("*");
  check("Production data access: no pay rows", (pay2.data ?? []).length === 0, `pay=${pay2.data?.length}`);
  const cOut = await asUser("outsider.casey@example.com");
  const ev = await cOut.from("events").select("id").eq("id", eventId);
  const files = await cOut.from("event_files").select("storage_path").eq("event_id", eventId);
  const { data: realFiles } = await cProd.from("event_files").select("storage_path").eq("event_id", eventId);
  const path = realFiles?.[0]?.storage_path;
  const dl = await cOut.storage.from("event-files").download(path);
  const signed = await cOut.storage.from("event-files").createSignedUrl(path, 60);
  const roster = await cOut.rpc("event_roster", { p_event: eventId });
  check("Outsider data access: event, file list, file download, signed link and roster all refused",
    (ev.data ?? []).length === 0 && (files.data ?? []).length === 0 && !!dl.error && !!signed.error && !!roster.error,
    `event=${ev.data?.length} files=${files.data?.length} download=${dl.error ? "refused" : "ALLOWED"} signed=${signed.error ? "refused" : "ALLOWED"} roster=${roster.error ? "refused" : "ALLOWED"}`);
  const cPl2 = cPlanner; const dlPl = await cPl2.storage.from("event-files").download(path);
  check("Planner on the show can download the show file", !dlPl.error);
  const anonC = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, { auth: { persistSession: false } });
  const anonEv = await anonC.from("events").select("id");
  check("Signed-out API access returns no events", (anonEv.data ?? []).length === 0, anonEv.error ? "refused" : `rows=${anonEv.data?.length}`);
  const su = await anonC.auth.signUp({ email: `uninvited.${Date.now()}@example.com`, password: "Uninvited-Test-1234" });
  check("Sign-up with an uninvited email is refused", !!su.error && !su.data?.user, su.error?.message ?? "ACCOUNT CREATED");
} catch (e) {
  check("Run completed without errors", false, String(e?.message ?? e).slice(0, 400));
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
