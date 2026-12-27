// Static checks (no database) on the sales workspace grants, the outreach default and the disposable sales check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const migrations = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const allSql = migrations.map((f) => readFileSync("supabase/migrations/" + f, "utf8")).join("\n");
const sales = readFileSync("supabase/migrations/20261226070000_ae_sales_workspace.sql", "utf8");
const fixes = readFileSync("supabase/migrations/20261226230000_ae_sales_fixes.sql", "utf8");
const check = readFileSync("supabase/tests/ae_sales_workspace_check.sql", "utf8");
const strip = (sql) => sql.replace(/--[^\n]*/g, "");
const appSources = ["src/app/account-executive/sales-actions.ts", "src/app/account-executive/sales/page.tsx",
  "src/app/admin/commissions/page.tsx", "src/app/sales-quotes/page.tsx"].map((f) => readFileSync(f, "utf8")).join("\n");
const granted = () => {
  const names = new Set();
  for (const m of strip(sales + "\n" + fixes).matchAll(/grant execute on function ([\s\S]*?) to authenticated;/g))
    for (const f of m[1].matchAll(/public\.([a-z_]+)\(/g)) names.add(f[1]);
  return names;
};

test("every sales function the app calls is granted to signed-in users (void included)", () => {
  const called = new Set([...appSources.matchAll(/rpc\("(sales_[a-z_]+)"/g)].map((m) => m[1]));
  assert.ok(called.has("sales_quote_void"));
  const missing = [...called].filter((f) => !granted().has(f));
  assert.deepEqual(missing, []);
});

test("internal sales helpers stay private", () => {
  for (const f of ["sales_can", "sales_recipient", "sales_log", "sales_quote_total"]) assert.ok(!granted().has(f), f);
});

test("sales outreach email ships disabled, after the sales migration", () => {
  assert.ok(migrations.indexOf("20261226230000_ae_sales_fixes.sql") > migrations.indexOf("20261226070000_ae_sales_workspace.sql"));
  assert.match(strip(fixes), /update public\.email_types set enabled = false, updated_at = now\(\) where key = 'sales_outreach' and managed_by = 'app';/);
  assert.match(strip(fixes), /grant execute on function public\.sales_quote_void\(uuid,uuid\) to authenticated;/);
  assert.doesNotMatch(strip(fixes), /\b(drop|delete|alter|revoke|create)\b/i, "the fix only grants and disables");
});

test("disposable check: refuses real databases and stale schemas, rolls everything back", () => {
  const begin = check.indexOf("\nbegin;"), guard = check.indexOf("do $guard$"), include = check.indexOf("\\ir account_executives_fixture.sql");
  assert.ok(check.indexOf("\\if :{?disposable}") < begin && begin < guard && guard < include && include < check.indexOf("do $test$"));
  assert.match(check, /email !~\* '@example\\\.\(test\|com\)\$'/);
  assert.match(check, /sm\.version = '20261226230000'/);
  assert.match(check.trimEnd(), /\nrollback;$/);
  assert.doesNotMatch(strip(check), /\bcommit\b(?! drop)/i);
  assert.equal((strip(check).match(/\bbegin;/g) ?? []).length, 1);
  assert.doesNotMatch(check, /vfegzpurhlsdansctrpl|supabase\.co|@gmail\.com/i);
});

test("disposable check: expected count matches, names are unique, variables cannot be ambiguous", () => {
  const body = strip(check);
  const sites = [...body.matchAll(/pg_temp\.chk\('([^']+)'/g)].map((m) => m[1]);
  const arr = (name) => (body.match(new RegExp(`${name} text\\[\\] := array\\[([\\s\\S]*?)\\];`))[1].match(/'[^']+'/g) ?? []).length;
  const expected = Number(body.match(/v_expected int := (\d+)/)[1]);
  assert.equal(sites.length - 1 + arr("v_entry") + arr("v_private"), expected);
  assert.equal(expected, 66);
  assert.equal(new Set(sites).size, sites.length);
  const declared = [...body.match(/do \$test\$\s*declare([\s\S]*?)\bbegin\b/)[1].matchAll(/\b([a-z_][a-z0-9_]*)\s+(?:uuid|text|jsonb|text\[\])/g)].map((m) => m[1]);
  assert.ok(declared.length >= 20);
  for (const v of [...declared, "v_fn", "v_tbl"]) assert.match(v, /^v_/, v);
  // Every v_ name used in the test block is declared, and no short bare names remain (comments and strings removed).
  const code = body.match(/do \$test\$([\s\S]*?)end \$test\$;/)[1].replace(/'(?:''|[^'])*'/g, "''");
  const used = new Set([...code.matchAll(/\bv_[a-z0-9_]+\b/g)].map((m) => m[0]));
  assert.deepEqual([...used].filter((v) => !declared.includes(v)), []);
  assert.doesNotMatch(code, /(?<![\w.])(r|j)(?![\w(])/);
});

test("disposable check covers each required scenario", () => {
  for (const name of ["voids_open_quote", "void_twice_refused", "client_cannot_accept_void_quote", "non_owner_cannot_void",
    "non_staff_refused", "non_owner_ae_refused", "missing_quotes_and_outreach_permissions_refused", "send_refused_after_opt_out",
    "recipient_without_consent_refused", "duplicate_claim_refused", "transfer_preserves_won_owner", "previous_owner_loses_access",
    "direct_reads_refused", "direct_writes_refused", "anon_denied", "anon_calls_refused", "super_grants_sales_permissions_via_ae_set_staff",
    "staff_cannot_grant_permissions", "outreach_email_disabled_by_default", "disabled_email_type_means_no_delivery",
    "commission_rate_starts_at_0", "rate_still_0_percent"])
    assert.ok(check.includes(name), name);
  assert.doesNotMatch(strip(check), /insert into public\.ae_staff/, "permissions are granted through ae_set_staff, not written directly");
  // The only non-zero rate calls are attempts by non-Super-Admins that must be refused; the rate is asserted to stay 0.
  for (const m of strip(check).matchAll(/sales_admin_rate\((\d+)\)/g)) assert.equal(m[1], "1000");
  assert.doesNotMatch(strip(check), /public\.sales_admin_adjust\(/);
});

test("every public function and table the check uses exists in the migrations", () => {
  const body = strip(check);
  const fns = new Set([...body.matchAll(/public\.([a-z_][a-z0-9_]*)\(/g)].map((m) => m[1]));
  const defined = new Set([...allSql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z_][a-z0-9_]*)\s*\(/gi)].map((m) => m[1].toLowerCase()));
  const isTable = (n) => new RegExp(`create table (?:if not exists )?public\\.${n}\\b`, "i").test(allSql);
  assert.deepEqual([...fns].filter((f) => !defined.has(f) && !isTable(f)), []);
  for (const t of ["sales_rate", "sales_accounts", "sales_deals", "sales_quotes", "sales_outreach", "sales_activity", "comm_prefs", "email_outbox", "email_types", "memberships", "orgs"])
    assert.ok(isTable(t), t);
});
