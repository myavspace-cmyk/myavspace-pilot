import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_UI, MENU_CATALOG, MENU_ICON_NAMES, parseUi, applyMenu, safeMenuHref } from "../../src/lib/ui-customization.ts";

test("sizes and app settings are bounded and invalid values fall back", () => {
  assert.deepEqual(parseUi(null), DEFAULT_UI);
  const ui = parseUi({ headerHeight: 96, bottomHeight: 72, headerLogoSize: 80, sidebarLogoSize: 100,
    appName: "Crew", appShortName: "Crew", appThemeColor: "#123456" });
  assert.equal(ui.headerHeight, 96); assert.equal(ui.bottomHeight, 72);
  assert.equal(ui.headerLogoSize, 80); assert.equal(ui.sidebarLogoSize, 100);
  assert.equal(ui.appName, "Crew"); assert.equal(ui.appThemeColor, "#123456");
  const bad = parseUi({ headerHeight: -1, bottomHeight: 1000, headerLogoSize: 1, sidebarLogoSize: NaN,
    appName: "", appThemeColor: "red" });
  assert.deepEqual(bad, DEFAULT_UI);
});

test("menus preserve account permissions, order and validated external links", () => {
  const shown = [["/", "Dashboard", "dashboard", true], ["/schedule?mode=crew", "Crew Schedule", "schedule", true]];
  const entries = [
    { href: "/admin", label: "Admin", icon: "settings" },
    { href: "/schedule", label: "Calls", icon: "schedule" },
    { href: "https://example.com/help", label: "Help desk", icon: "suggest" },
    { href: "/", label: "Home", icon: "dashboard" },
  ];
  assert.deepEqual(applyMenu(shown, entries).map(x => x[0]), ["/schedule?mode=crew", "https://example.com/help", "/"]);
  assert.equal(applyMenu(shown, null), shown);
  assert.deepEqual(applyMenu(shown, []), []);
  for (const href of ["javascript:alert(1)", "//evil.example", "/admin/security", "https://user:pass@example.com", "http://example.com"])
    assert.equal(safeMenuHref(href), false, href);
  assert.equal(parseUi({ ...DEFAULT_UI, side: [entries[1], entries[1]] }).side, null);
  assert.equal(parseUi({ ...DEFAULT_UI, bottom: [{ href: "/", label: "Home", icon: "bad" }] }).bottom, null);
  assert.ok(MENU_CATALOG.every(x => MENU_ICON_NAMES.includes(x.icon)));
});

test("customization writes require a fresh super admin and never expose stored pixels publicly", () => {
  const sql = readFileSync("supabase/migrations/20261227090000_ui_customization.sql", "utf8");
  assert.match(sql, /alter table public.ui_customization enable row level security/);
  assert.match(sql, /perform public.admin_require_super\(true\)/);
  assert.match(sql, /p_expected_version <> r.version/);
  assert.match(sql, /octet_length\(p_rgba\) = p_width \* p_height \* 4/);
  assert.match(sql, /exists \(select 1 from public.labor_roster where user_id = auth.uid\(\)\)/);
  assert.match(sql, /not exists \(select 1 from public.memberships where user_id = auth.uid\(\)\)/);
  assert.match(sql, /grant execute on function public.app_install_metadata\(\) to anon, authenticated/);
  assert.match(sql, /admin_audit_write\('ui_customization_save'/);
  const sw = readFileSync("public/sw.js", "utf8");
  assert.doesNotMatch(sw, /caches\.|indexedDB/);
});
