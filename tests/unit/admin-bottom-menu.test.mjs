import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(f, "utf8");
const shell = read("src/app/Shell.tsx");
const menu = read("src/app/MobileMenu.tsx");
const nav = read("src/app/admin/AdminNav.tsx");
const css = read("src/app/menu-organizer.css");

test("Super Admin phone popup: the MAVS Admin sections, grouped, filtered by the admin's permissions", () => {
  assert.match(shell, /const adminSheet = wsMenu && phoneKey === "super_admin" && adm \? adminSheetGroups\(adm\.permissions, adm\.role === "super_admin", active\) : undefined;/);
  assert.match(shell, /groups: adminSheet \} : undefined\}/);
  // Same list and same permission checks as the desktop column.
  assert.match(nav, /export function adminSheetGroups\(perms: string\[\], isSuper: boolean, active: string\) \{\s*return ADMIN_GROUPS\.map/);
  assert.match(nav, /items: g\.items\.filter\(\(it\) => it\.href && it\.ok\(perms, isSuper\)\)/);
  assert.match(nav, /const on = \(it: Item\) => adminItemOn\(it, active\);/);
  // The popup shows the groups instead of the old workstation list.
  assert.match(menu, /\{sheet\.groups\?\.length \? \(\s*<div className="ms-list" data-testid="ms-admin">/);
  assert.match(menu, /\) : \(\s*<div className="ms-list">\{sheet\.items\.map\(link\)\}/);
});

test("top section list: gone on phones only when the popup has it; computers keep the left column", () => {
  assert.match(shell, /const adminSheetOn = !!adminSheet\?\.length;/);
  assert.match(shell, /<div className=\{`adm-layout\$\{adminSheetOn \? " adm-sheet" : ""\}`\}><AdminNav /);
  const phone = css.slice(css.indexOf("@media (max-width: 760px) {"), css.indexOf("@media (prefers-reduced-motion"));
  assert.match(phone, /\.adm-layout\.adm-sheet > \.adm-nav \{ display: none; \}/);
  assert.doesNotMatch(css.slice(0, css.indexOf("@media (max-width: 760px) {")), /adm-nav/);
});

test("other workstations keep their popup list", () => {
  assert.match(shell, /phoneKey === "super_admin"/);
  assert.match(menu, /export type MSheet = \{ title: string; ws: string; items: MItem\[\]; hidden: MItem\[\]; groups\?: MGroup\[\] \};/);
});
