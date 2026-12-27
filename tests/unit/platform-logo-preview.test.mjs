import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("Super Admin logo access keeps the freelancer restriction and denies anonymous callers", async () => {
  const sql = await read("supabase/migrations/20261227091000_admin_platform_logo_preview.sql");
  assert.match(sql, /auth\.uid\(\) is not null/);
  assert.match(sql, /public\.admin_is_super\(\) or \(/);
  assert.match(sql, /exists \(select 1 from public\.labor_roster where user_id = auth\.uid\(\)\)/);
  assert.match(sql, /not exists \(select 1 from public\.memberships where user_id = auth\.uid\(\)\)/);
  assert.match(sql, /revoke all on function public\.get_platform_ui_logo\(bigint\) from public, anon/);
});

test("customization previews each platform image before saving", async () => {
  const editor = await read("src/app/admin/customization/PlatformLogoEditor.tsx");
  const page = await read("src/app/admin/customization/page.tsx");
  const kinds = await read("src/lib/platform-logo-assets.ts");
  assert.match(kinds, /"app_icon", "header", "sidebar", "sidebar_dark"/);
  assert.match(editor, /platformNavLogoUrl\(kind, version\)/);
  assert.match(editor, /URL\.createObjectURL\(next\)/);
  assert.match(editor, /URL\.revokeObjectURL\(localUrl\)/);
  assert.match(page, /<PlatformLogoEditor assets=\{assets\}/);
});

test("dark sidebar uses its own asset for explicit and system dark themes", async () => {
  const shell = await read("src/app/Shell.tsx"), css = await read("src/app/platform-logo.css");
  assert.match(shell, /platformLogoDarkUrl=\{navLogoUrl\("sidebar_dark"\)\}/);
  assert.match(css, /\[data-app-theme=dark\] \.platform-logo-dark/);
  assert.match(css, /prefers-color-scheme: dark/);
});

test("header upload guidance uses the 275 by 150 standard and a proportional preview", async () => {
  const editor = await read("src/app/admin/customization/PlatformLogoEditor.tsx");
  const assets = await read("src/lib/platform-logo-assets.ts");
  assert.match(assets, /HEADER_LOGO_SIZE = \{ width: 275, height: 150 \}/);
  assert.match(editor, /HEADER_LOGO_SIZE\.width} × \$\{HEADER_LOGO_SIZE\.height}/);
  assert.match(editor, /kind === "header" \? HEADER_LOGO_SIZE\.width \* 0\.4 : 220/);
  assert.match(editor, /kind === "header" \? HEADER_LOGO_SIZE\.height \* 0\.4 : 76/);
});
