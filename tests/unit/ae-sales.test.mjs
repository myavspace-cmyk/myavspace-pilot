import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quoteLines, lineText, percentBps, uuid, STAGES } from "../../src/lib/sales.ts";

const sql = readFileSync("supabase/migrations/20261226070000_ae_sales_workspace.sql", "utf8");
test("quote lines validate decimal quantities and prices", () => {
  const lines = quoteLines("Setup | 2 | 125.50\nSupport | 1 | 10");
  assert.deepEqual(quoteLines(lineText(lines)), lines);
  for (const bad of ["", "Setup | 0 | 10", "Setup | 1 | -1", "Setup | 1 | 1e4", "Setup | 1 | 1 | x"])
    assert.throws(() => quoteLines(bad));
});
test("commission percentages use integer basis points", () => {
  assert.equal(percentBps("0"), 0);
  assert.equal(percentBps("3.25"), 325);
  assert.equal(percentBps("100"), 10000);
  for (const bad of ["", "-1", "100.01", "1.234", "NaN"]) assert.throws(() => percentBps(bad));
});
test("pipeline stages and identifier validation", () => {
  assert.ok(Object.hasOwn(STAGES, "won"));
  assert.equal(uuid("12345678-1234-1234-1234-123456789abc"), true);
  assert.equal(uuid("../admin"), false);
});
test("sales tables are private and admin mutations require a fresh super session", () => {
  for (const t of ["sales_rate","sales_accounts","sales_deals","sales_quotes","sales_outreach","sales_activity"])
    assert.ok(sql.includes("alter table public." + t + " enable row level security"));
  for (const fn of ["sales_admin_rate","sales_admin_adjust","sales_admin_transfer"]) {
    const body = sql.split("create function public." + fn + "(")[1].split("end $$;")[0];
    assert.match(body, /perform public\.admin_require_super\(true\)/);
  }
  assert.match(sql, /a\.owner_id=auth\.uid\(\)/);
  assert.match(sql, /public\.email_allowed\(m\.recipient,'announcement'\)/);
  assert.match(sql, /public\.sales_recipient\(q\.org_id,auth\.uid\(\)\)/);
  assert.match(sql, /round\(d\.amount\*d\.rate_bps\/10000,2\)/);
});
