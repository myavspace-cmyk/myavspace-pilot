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

test("customization shows the saved logo and the selected file before saving", async () => {
  const editor = await read("src/app/admin/customization/CustomizationEditor.tsx");
  const page = await read("src/app/admin/customization/page.tsx");
  assert.match(editor, /api\/platform-logo\?v=\$\{logoVersion\}/);
  assert.match(editor, /URL\.createObjectURL\(file\)/);
  assert.match(editor, /URL\.revokeObjectURL\(previewUrl\)/);
  assert.match(page, /logoVersion=\{row\.logoVersion\}/);
});
