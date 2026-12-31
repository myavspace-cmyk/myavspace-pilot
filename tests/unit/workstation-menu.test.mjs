// Workstation menus: the layout agreed on Issue #12 (light/dark sidebar with a divider, fixed top three, outlined box
// with each account's own shortcuts, and the per-account phone bar). Rules in src/lib/workstation-menu.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accountBar, barKey, phoneBarKey, customizePhoneBar, BARS, FIXED_TOP, NOT_BUILT, sidebarLayout } from "../../src/lib/workstation-menu.ts";
import { workstations, currentWorkstation } from "../../src/lib/workstation.ts";

const shell = readFileSync("src/app/Shell.tsx", "utf8");
const css = readFileSync("src/app/globals.css", "utf8");
const labels = (b) => b.map((x) => x.label);
const ws = (key, subs = []) => ({ key, label: key, subs: subs.map((k) => ({ key: k, label: k, href: "/" })) });
const ALL = ["/notifications", "/", "/messages", "/bulletin", "/tasks", "/classes", "/gigs", "/jobs", "/schedule?mode=crew", "/schedule", "/requests",
  "/crew", "/find", "/find-av", "/data", "/admin", "/account-executive", "/settings"];

test("phone bars match what the owner agreed (pages not built yet are held back)", () => {
  assert.deepEqual(labels(accountBar("freelancer", ALL)), ["Bulletin", "Tasks", "Classes", "Gigs", "Jobs"]);
  assert.deepEqual(labels(accountBar("staff", ALL)), ["Bulletin", "Tasks", "Classes", "My Schedule", "Messages"]);
  assert.deepEqual(labels(accountBar("labor_provider", ALL)), ["Crew Schedule", "Tasks", "Coordinator", "Staff", "Find freelancers"]);
  assert.deepEqual(labels(accountBar("production", ALL)), ["Crew Schedule", "Quote requests", "Staff Roster", "Data", "Find freelancers"]);
  // Data only where job costing is on (it is in the menu only then).
  assert.deepEqual(labels(accountBar("production", ALL.filter((h) => h !== "/data"))), ["Crew Schedule", "Quote requests", "Staff Roster", "Find freelancers"]);
  assert.deepEqual(labels(accountBar("labor_department", ALL)), ["Crew Schedule", "Staff Roster", "Find freelancers", "Tasks", "Messages"]);
  assert.deepEqual(labels(accountBar("event_planner", ALL)), ["Shows", "Find AV Services", "Quote requests", "Messages", "Notifications"]);
  assert.deepEqual(labels(accountBar("super_admin", ALL)), ["Super Admin", "Account Executive", "Messages", "Sign-ups", "Support"]);
  assert.deepEqual(labels(accountBar("platform_ae", ALL)), ["Account Executive", "Messages", "Notifications"]);
  assert.deepEqual(NOT_BUILT, { staff: ["Check-in"], labor_provider: ["Data"], production: ["Companies", "Labor Department"] });
});

test("a shortcut only appears when the page is already in that account's menu", () => {
  assert.deepEqual(labels(accountBar("super_admin", ["/", "/messages", "/account-executive"])), ["Account Executive", "Messages"]);
  assert.deepEqual(labels(accountBar("production", ["/", "/requests"])), ["Quote requests"]);
  // Staff never have Crew Schedule in their menu; My Schedule is the schedule page's own view for them.
  assert.deepEqual(labels(accountBar("staff", ["/", "/bulletin"])), ["Bulletin", "My Schedule"]);
  assert.deepEqual(accountBar(null, ALL), []);
  for (const [k, list] of Object.entries(BARS)) for (const [href] of list) assert.ok(href.startsWith("/"), `${k} ${href} is an app page`);
});

test("which bar: by workstation, Labor Department members, Super Admin vs platform AE", () => {
  assert.equal(barKey(ws("freelancer"), undefined), "freelancer");
  assert.equal(barKey(ws("staff"), undefined), "staff");
  assert.equal(barKey(ws("production"), { role: "member", department: "labor" }), "labor_department");
  assert.equal(barKey(ws("production"), { role: "admin", department: "labor" }), "production");
  assert.equal(barKey(ws("production"), { role: "member", department: null }), "production");
  assert.equal(barKey(ws("platform", ["super_admin", "account_executive"]), undefined), "super_admin");
  assert.equal(barKey(ws("platform", ["account_executive"]), undefined), "platform_ae");
  assert.equal(barKey(null, undefined), null);
  const sa = workstations({ isFreelancer: true, memberships: [], inhouseTech: false, admin: { role: "super_admin", state: "ok" }, platformAe: true });
  assert.equal(barKey(currentWorkstation(sa, "/admin/signups"), undefined), "super_admin");
  assert.equal(barKey(currentWorkstation(sa, "/"), undefined), "freelancer");
});

test("sidebar: fixed three on top in order, box = bar minus the fixed three, nothing listed twice", () => {
  const items = ["/messages", "/bulletin", "/", "/tasks", "/notifications", "/crew", "/schedule?mode=crew", "/settings"].map((h) => [h, h, "x", true]);
  const bar = accountBar("labor_department", items.map((t) => t[0]));
  const { top, rest, inBox } = sidebarLayout(items, bar);
  assert.deepEqual(top.map((t) => t[0]), [...FIXED_TOP]);
  assert.deepEqual(rest.map((t) => t[0]), ["/bulletin", "/settings"]);
  assert.ok(inBox("/crew") && inBox("/schedule?mode=crew") && inBox("/tasks") && !inBox("/messages"));
});

test("shell wiring: only with the workstations switch; phone bar respects a Super Admin's custom bottom menu", () => {
  assert.match(shell, /const bar = wsOn \? accountBar\(barKey\(here,/);
  assert.match(shell, /const wsBottom = wsOn \? phoneBar\.map/);
  assert.match(shell, /customizePhoneBar\(accountBar\(phoneKey/);
  assert.match(shell, /bottom=\{(?:wsMenu \? wsMenu\.bar\.map\(toM\) : )?wsBottom \?\? bottomItems\.map\(mi\)\}/);
  assert.match(shell, /<aside className=\{wsOn \? "side ws-side" : "side"\}/);
  assert.match(shell, /[{:] ?layout \? <>\{layout\.top\.map\(link\)\}/);
  assert.match(shell, /<div className="nav-grp" role="group" aria-label="Your shortcuts" data-testid="ws-box">/);
  assert.match(shell, /: companySide\.map\(link\)\}/, "switch off: menu unchanged");
});

test("sidebar follows Light/Dark with a divider line, only for workstations", () => {
  assert.match(css, /\.side\.ws-side\{border-right:1px solid rgba\(255,255,255,\.12\)\}/);
  assert.match(css, /html:root\[data-app-theme=light\] \.side\.ws-side\{background:var\(--card\);color:var\(--ink\);border-right:1px solid var\(--line\)\}/);
  assert.match(css, /@media \(prefers-color-scheme:light\)\{\n  html:root:not\(\[data-app-theme=dark\]\) \.side\.ws-side\{background:var\(--card\)/);
  const light = css.slice(css.indexOf("/* Workstations menu (switch: workstations)"));
  for (const line of light.split("\n").filter((l) => l.includes("{") && l.includes(".side"))) {
    const sel = line.trim().split("{")[0];
    if (sel.startsWith("@media") || sel === ".side.ws-side") continue;
    for (const part of sel.split(",")) assert.match(part.trim(), /^html:root(\[data-app-theme=light\]|:not\(\[data-app-theme=dark\]\)) \.side\.ws-side/, part);
  }
});

test("personal phone menus never inherit platform shortcuts", () => {
  const platform = { key: "platform", label: "Platform Administration", subs: [{ key: "account_executive", label: "Account Executive", href: "/account-executive" }] };
  const key = phoneBarKey(platform, undefined, "/settings", false);
  assert.equal(key, "freelancer");
  assert.equal(phoneBarKey(platform, undefined, "/account-executive", false), "platform_ae");
  assert.equal(phoneBarKey(platform, undefined, "/admin/signups", false), "platform_ae");
  const freelancer = accountBar(key, ALL);
  const platformOnly = [{ href: "/account-executive", label: "Account Executive", icon: "crew" },
    { href: "/messages", label: "Messages", icon: "bulletin" }];
  assert.deepEqual(customizePhoneBar(freelancer, platformOnly), freelancer);
  assert.deepEqual(labels(customizePhoneBar(freelancer, [...platformOnly, { href: "/gigs", label: "Gigs", icon: "gigs" }])), ["Gigs"]);
});

test("phone customization preserves role-specific schedule links", () => {
  const staff = accountBar("staff", ALL);
  const customized = customizePhoneBar(staff, [{ href: "/schedule", label: "Crew Schedule", icon: "schedule" }]);
  assert.deepEqual(customized, [{ href: "/schedule?v=agenda", label: "My Schedule", icon: "schedule" }]);
});

test("workstation phone shortcuts stay visible at the viewport bottom", () => {
  const mobile = readFileSync("src/app/MobileMenu.tsx", "utf8");
  const css = readFileSync("src/app/account-header.css", "utf8");
  assert.match(shell, /fixedShortcuts=\{wsOn\}/);
  assert.match(mobile, /hidden=\{!fixedShortcuts && menu !== "bar"\}/);
  assert.match(mobile, /\{!fixedShortcuts && <button/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*?\.app \.tmenu\.fixed-shortcuts\s*\{[^}]*position: fixed;[^}]*bottom: 0;/);
  assert.match(css, /\.app \.fixed-shortcuts \.tm-row:not\(\[hidden\]\)\s*\{[^}]*overflow-x: auto;/);
  assert.match(css, /body\.has-fixed-shortcuts main\s*\{[^}]*safe-area-inset-bottom/);
});
