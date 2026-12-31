import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanPref, isStandard, MENU_TITLE, organize, parsePrefs, workstationList, STANDARD } from "../../src/lib/menu-organizer.ts";
import { BARS } from "../../src/lib/workstation-menu.ts";

const it = (href, label = href) => ({ href, label, icon: "x" });
const hrefs = (xs) => xs.map((x) => x.href);
const freelancerBar = BARS.freelancer.map(([h, l, i]) => ({ href: h, label: l, icon: i }));

test("default order: today's bar first, then the workstation's other pages; standard pages stay in the right-side menu", () => {
  const list = workstationList(freelancerBar, [it("/notifications"), it("/invoices"), it("/settings"), it("/quiz"), it("/jobs")]);
  assert.deepEqual(hrefs(list), ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs", "/invoices", "/quiz"]);
  const o = organize(list, null);
  assert.deepEqual(hrefs(o.bar), hrefs(freelancerBar), "no preferences = today's bar exactly");
  assert.equal(o.hidden.length, 0);
});

test("a workstation bar that already uses standard pages keeps them (Event Planner)", () => {
  const bar = BARS.event_planner.map(([h, l, i]) => ({ href: h, label: l, icon: i }));
  assert.deepEqual(hrefs(organize(workstationList(bar, [it("/messages"), it("/billing")])).bar), hrefs(bar));
});

test("user order: saved pages first in their order; new pages keep their default place after; unknown pages ignored", () => {
  const list = [it("/a"), it("/b"), it("/c"), it("/d"), it("/e"), it("/f"), it("/g")];
  const o = organize(list, { order: ["/f", "/c", "/gone", "/a"], hidden: [] });
  assert.deepEqual(hrefs(o.visible), ["/f", "/c", "/a", "/b", "/d", "/e", "/g"]);
  assert.deepEqual(hrefs(o.bar), ["/f", "/c", "/a", "/b", "/d"]);
});

test("hidden pages leave the bar and the list but stay recoverable", () => {
  const list = [it("/a"), it("/b"), it("/c"), it("/d"), it("/e"), it("/f")];
  const o = organize(list, { order: ["/a", "/b", "/c", "/d", "/e", "/f"], hidden: ["/b", "/x"] });
  assert.deepEqual(hrefs(o.bar), ["/a", "/c", "/d", "/e", "/f"], "the 6th page moves up into the bar");
  assert.deepEqual(hrefs(o.hidden), ["/b"]);
  assert.equal(organize(list, { order: [], hidden: hrefs(list) }).bar.length, 0);
});

test("query-string pages count as one page (Crew Schedule)", () => {
  const list = [it("/schedule?mode=crew", "Crew Schedule"), it("/crew")];
  const o = organize(list, { order: ["/crew", "/schedule"], hidden: [] });
  assert.deepEqual(hrefs(o.visible), ["/crew", "/schedule?mode=crew"], "keeps the page's own link");
});

test("what may be saved: paths only, each once, hidden only if ordered, at most 60", () => {
  assert.deepEqual(cleanPref(["/a", "/a", "/schedule?mode=crew", "https://evil.example", "//x", "/A", 5, null, "/ok-1/x_y"], ["/a", "/zzz"]),
    { order: ["/a", "/schedule", "/ok-1/x_y"], hidden: ["/a"] });
  assert.equal(cleanPref(Array.from({ length: 80 }, (_, n) => "/p" + n), []).order.length, 60);
  assert.deepEqual(cleanPref("nope", {}), { order: [], hidden: [] });
});

test("reading saved preferences ignores anything unexpected", () => {
  assert.deepEqual(parsePrefs(null), {});
  assert.deepEqual(parsePrefs([1]), {});
  const p = parsePrefs({ production: { order: ["/crew", "/find"], hidden: ["/find"] }, bogus: { order: ["/a"] }, staff: "x" });
  assert.deepEqual(p, { production: { order: ["/crew", "/find"], hidden: ["/find"] } });
});

test("MAVS Admin stays in the right-side menu, even for the Super Admin workstation", () => {
  const bar = BARS.super_admin.map(([h, l, i]) => ({ href: h, label: l, icon: i }));
  const list = workstationList(bar, [it("/admin"), it("/account-executive")]);
  assert.ok(!hrefs(list).includes("/admin"));
  assert.deepEqual(hrefs(list).slice(0, 2), ["/account-executive", "/messages"]);
});

test("every workstation has a menu title; the right-side menu keeps the standard pages", () => {
  for (const k of Object.keys(BARS)) assert.match(MENU_TITLE[k], / Menu$/, k);
  assert.equal(MENU_TITLE.freelancer, "Freelancer Menu", "the title freelancers already saw");
  for (const h of ["/notifications", "/", "/messages", "/help", "/profile", "/plans", "/settings", "/admin"]) assert.ok(isStandard(h), h);
  assert.equal(STANDARD.length, 8, "MAVS Admin sits in the right-side menu (owner, 2026-12-31)");
  for (const h of ["/company-admin", "/team", "/account-executive", "/jobs"]) assert.ok(!isStandard(h), h + " belongs to its workstation");
});

test("shell: the organizer only runs with both switches on, and keeps today's menus otherwise", () => {
  const s = readFileSync("src/app/Shell.tsx", "utf8");
  assert.match(s, /const orgOn = wsOn && featureOn\("menu_organizer"\) && !!phoneKey;/);
  assert.match(s, /const prefData = orgOn \? ud\?\.menuPrefs \?\? null : null;/);
  assert.match(readFileSync("src/lib/shell-data.ts", "utf8"), /featureOn\("workstations"\) && featureOn\("menu_organizer"\) \? sb\.rpc\("my_menu_prefs"\) : none,/);
  assert.match(s, /bottom=\{wsMenu \? wsMenu\.bar\.map\(toM\) : wsBottom \?\? bottomItems\.map\(mi\)\}/);
  assert.match(s, /rest=\{wsMenu \? shown\.filter\(\(t\) => isStandard\(t\[0\]\) && !isPlatformSub\(t\[0\]\)\)\.map\(mi\) : sideItems/);
  assert.match(s, /\{!orgSide && platformRest\.length > 0 &&/);
  assert.match(s, /data-testid="ws-organize"/);
  // The list is built from pages already in this account's menu.
  assert.match(s, /workstationList\(phoneBar, shown\.filter\(/);
});

test("phone: one brand-color bar with the workstation name and an arrow pops the menu up; no shortcut slots", () => {
  const m = readFileSync("src/app/MobileMenu.tsx", "utf8");
  const sheet = m.slice(m.indexOf("{sheet && hasBar && ("), m.indexOf("{!sheet && hasBar && ("));
  assert.ok(sheet.indexOf('data-testid="msheet"') < sheet.indexOf('data-testid="tm-tab"'), "the menu slides up above the bar");
  assert.match(sheet, /<button type="button" className="tm-bar" aria-expanded=\{sheetOpen\}/, "same brand bar as the old Technician Menu");
  assert.match(sheet, /\{sheet\.title\}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" \/><\/svg>/);
  assert.doesNotMatch(sheet, /tm-row|bottom\.map/, "no shortcut slots at the bottom");
  assert.doesNotMatch(sheet, /fixed-shortcuts/);
  assert.match(sheet, /aria-expanded=\{sheetOpen\} aria-controls="m-sheet"/);
  assert.match(sheet, /inert=\{!sheetOpen\}/);
  // Navigation only on the phone (owner, 2026-12-31): no Organize button, no editing mode, no header row.
  assert.match(sheet, /<div className="ms-list">\{sheet\.items\.map\(link\)\}/, "every saved, visible page is a link");
  assert.doesNotMatch(m, /MenuOrganizer|organizing|ms-organize|className="ms-h"/);
  assert.doesNotMatch(readFileSync("src/app/menu-organizer.css", "utf8"), /\.ms-h\b/, "no leftover header space");
  // Organizing stays available on desktop, and the phone menu still follows the saved order.
  assert.match(readFileSync("src/app/Shell.tsx", "utf8"), /data-testid="ws-organize"><summary>Organize menu<\/summary>\s*<MenuOrganizer ws=\{phoneKey!\}/);
  assert.match(readFileSync("src/app/Shell.tsx", "utf8"), /sheet=\{wsMenu \? \{ title: MENU_TITLE\[phoneKey!\], ws: phoneKey!, items: wsMenu\.visible\.map\(toM\)/);
  const css = readFileSync("src/app/menu-organizer.css", "utf8");
  assert.match(css, /prefers-reduced-motion: reduce/);
  // The right-side menu (z-index 45, backdrop 44 in demo.css) covers the bottom bar.
  const z = Number(css.match(/\.app \.tmenu\.msheet-on \{[^}]*z-index: (\d+)/)[1]);
  const demo = readFileSync("src/app/demo.css", "utf8");
  assert.ok(z < Number(demo.match(/\.dr-bg\{[^}]*z-index:(\d+)/)[1]) && z < Number(demo.match(/\.drawer\{[^}]*z-index:(\d+)/)[1]), "bar sits under the right-side menu");
  const org = readFileSync("src/app/MenuOrganizer.tsx", "utf8");
  for (const id of ["mo-up", "mo-down", "mo-hide", "mo-reset", "mo-done"]) assert.ok(org.includes(`data-testid="${id}"`), id);
  const act = readFileSync("src/app/menu-actions.ts", "utf8");
  assert.match(act, /^"use server";/);
  assert.match(act, /featureOn\("menu_organizer"\)/);
  assert.match(act, /sb\.rpc\("my_menu_save", \{ p_workstation: ws, p_order: p\.order, p_hidden: p\.hidden \}\)/);
});

test("migration: own rows only, no direct table access, nothing else changed", () => {
  const sql = readFileSync("supabase/migrations/20261231040000_user_menu_prefs.sql", "utf8");
  const top = sql.replace(/--.*$/gm, "").replace(/\$\$[\s\S]*?\$\$/g, "$$$$");
  assert.deepEqual([...top.matchAll(/\b(?:alter|create)\s+table\s+(\S+)/gi)].map((m) => m[1]), ["public.user_menu_prefs", "public.user_menu_prefs"]);
  assert.doesNotMatch(top, /\b(insert\s+into|update|delete\s+from|truncate|drop)\b/i);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.user_menu_prefs from public, anon, authenticated;/);
  assert.equal((sql.match(/security definer set search_path = ''/g) ?? []).length, 3);
  assert.equal((sql.match(/auth\.uid\(\)/g) ?? []).length, 5);
  assert.match(sql, /grant execute on function public\.my_menu_prefs\(\), public\.my_menu_save\(text, text\[\], text\[\]\), public\.my_menu_reset\(text\) to authenticated;/);
});
