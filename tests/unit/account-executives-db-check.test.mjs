// Static checks on the Account Executive database check and its fixture (no database needed): safety guards,
// rollback, fictional data only, the expected check count, and that every function it calls exists in the migrations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const check = readFileSync("supabase/tests/account_executives_check.sql", "utf8");
const fixture = readFileSync("supabase/tests/account_executives_fixture.sql", "utf8");
const migrations = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
  .map((f) => readFileSync("supabase/migrations/" + f, "utf8")).join("\n");
const strip = (sql) => sql.replace(/--[^\n]*/g, "");

test("refuses to run without the disposable flag, and on databases with real accounts", () => {
  const begin = check.indexOf("\nbegin;");
  assert.ok(check.indexOf("\\if :{?disposable}") > -1 && check.indexOf("\\if :{?disposable}") < begin, "flag check before begin");
  assert.match(check, /\\quit 3/);
  const guard = check.indexOf("do $guard$"), include = check.indexOf("\\ir account_executives_fixture.sql"), first = check.indexOf("pg_temp.chk('");
  assert.ok(begin < guard && guard < include && include < check.indexOf("create function pg_temp.act") && include < first, "guard, then fixture, then checks");
  assert.match(check, /current_setting\('ae_check\.disposable', true\) is distinct from 'yes'/);
  assert.match(check, /email !~\* '@example\\\.\(test\|com\)\$'/);
  assert.match(fixture, /to_regclass\('pg_temp\.ae_check_guard'\) is null/);
  assert.match(check, /create temp table ae_check_guard/);
});

test("everything is rolled back and nothing is committed", () => {
  assert.match(check.trimEnd(), /\nrollback;$/);
  for (const sql of [check, fixture]) {
    assert.doesNotMatch(strip(sql), /\bcommit\b(?! drop)/i);
    assert.doesNotMatch(strip(sql), /\b(alter|drop)\s+(table|function|policy|role)\b/i);
  }
  assert.equal((strip(check).match(/\bbegin;/g) ?? []).length, 1);
});

test("fixture uses fictional @example.test accounts only and creates no credentials", () => {
  const emails = [...fixture.matchAll(/'ae\.' \|\| v_key \|\| '(@[a-z.]+)'/g)].map((m) => m[1]);
  assert.ok(emails.length >= 2 && emails.every((e) => e === "@example.test"), emails.join(","));
  assert.deepEqual([...fixture.matchAll(/array\['super','staff','user','client1','client2'\]/g)].length, 1);
  assert.doesNotMatch(strip(fixture), /encrypted_password|api_key|service_role/i);
  assert.match(fixture, /already exist; use a fresh disposable stack/);
  for (const sql of [check, fixture]) {
    assert.doesNotMatch(sql, /vfegzpurhlsdansctrpl|supabase\.co|@gmail\.com/i);
    assert.doesNotMatch(strip(sql), /@example\.com'/, "no seeded production-style accounts");
  }
});

test("expected count matches the checks in the file and names are unique", () => {
  const sites = [...strip(check).matchAll(/pg_temp\.chk\('([^']+)'/g)].map((m) => m[1]);
  const loopCalls = (check.match(/denied_calls := array\[([\s\S]*?)\];/)[1].match(/'select public\./g) ?? []).length;
  const expected = Number(check.match(/expected int := (\d+)/)[1]);
  assert.equal(sites.length - 1 + loopCalls, expected, `${sites.length} call sites, ${loopCalls} denied calls`);
  assert.equal(expected, 70);
  assert.equal(new Set(sites).size, sites.length);
  assert.match(check, /if f = 0 and total = expected then/);
});

test("every public function the check and fixture call exists in the migrations", () => {
  const called = new Set([...strip(check + "\n" + fixture).matchAll(/public\.([a-z_][a-z0-9_]*)\(/g)].map((m) => m[1]));
  const defined = new Set([...migrations.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z_][a-z0-9_]*)\s*\(/gi)].map((m) => m[1].toLowerCase()));
  const isTable = (n) => new RegExp(`create table (?:if not exists )?public\\.${n}\\b`, "i").test(migrations); // insert into public.t(cols)
  const missing = [...called].filter((f) => !defined.has(f) && !isTable(f));
  assert.deepEqual(missing, []);
  assert.ok(called.size >= 25, `${called.size} functions`);
});

test("every table the check reads exists in the migrations", () => {
  const tables = new Set([...check.matchAll(/fin_tables text\[\] := array\[([\s\S]*?)\];/g)][0][1].match(/'([a-z_]+)'/g).map((t) => t.slice(1, -1)));
  for (const t of ["ae_staff", "ae_assignments", "ae_activity", "pilot_invites", "admin_members", "account_controls"]) tables.add(t);
  const missing = [...tables].filter((t) => !new RegExp(`create table (?:if not exists )?public\\.${t}\\b`, "i").test(migrations));
  assert.deepEqual(missing, []);
});

// Split "a, f(b, c), 'x, y'" at top-level commas only.
const splitTop = (s) => {
  const out = []; let depth = 0, q = false, cur = "";
  for (const ch of s) {
    if (ch === "'") q = !q;
    if (!q && ch === "(") depth++;
    if (!q && ch === ")") depth--;
    if (!q && depth === 0 && ch === ",") { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
// The latest pilot_invites_check in the migrations, as the list of columns it ORs together.
const inviteCheckColumns = () => {
  const defs = [...migrations.matchAll(/add constraint pilot_invites_check\s+check\s*\(([\s\S]*?)\);/gi)];
  assert.ok(defs.length, "pilot_invites_check is defined in the migrations");
  return defs.at(-1)[1].split(/\s+or\s+/i).map((t) => t.trim().replace(/^\(+|\)+$/g, "").replace(/\s+is not null$/i, ""));
};

test("fixture invites satisfy pilot_invites_check as the migrations define it", () => {
  const cols = inviteCheckColumns();
  assert.deepEqual(cols, ["org_id", "freelancer_of", "platform_admin", "independent"]);
  const inserts = [...strip(fixture).matchAll(/insert into public\.pilot_invites\s*\(([^)]*)\)\s*values\s*\(([\s\S]*?)\);/gi)];
  assert.ok(inserts.length >= 1, "the fixture creates invites");
  for (const [, colList, valueList] of inserts) {
    const names = colList.split(",").map((c) => c.trim());
    const values = splitTop(valueList);
    assert.equal(values.length, names.length, `columns and values line up: ${colList}`);
    const set = Object.fromEntries(names.map((n, i) => [n, values[i].toLowerCase()]));
    const satisfied = cols.some((c) => c in set && !["null", "false", "'f'"].includes(set[c]));
    assert.ok(satisfied, `invite (${colList}) sets none of ${cols.join(", ")} (independent defaults to false)`);
    assert.ok(!("platform_admin" in set) || set.platform_admin === "false", "fixture invites never grant platform admin");
  }
});

test("fixture: v_-prefixed PL/pgSQL variables and alias-qualified columns, so nothing is ambiguous", () => {
  const body = strip(fixture).match(/do \$fixture\$([\s\S]*?)end \$fixture\$;/)[1];
  const declared = [...body.match(/declare([\s\S]*?)\bbegin\b/)[1].matchAll(/([a-z_][a-z0-9_]*)\s+(?:uuid|text|jsonb|bigint|integer|int|boolean|record)\b/g)].map((m) => m[1]);
  const loopVars = [...body.matchAll(/\bforeach\s+([a-z_]\w*)\s+in\b/g)].map((m) => m[1]);
  assert.deepEqual(declared, ["v_key", "v_uid"]);
  for (const v of [...declared, ...loopVars]) assert.match(v, /^v_/, `variable ${v} must be v_-prefixed`);
  // The run that failed on 2026-12-25 (run 51861409414): 'column reference "k" is ambiguous'. No variable may share
  // a name with a column of the fixture's own temp table.
  for (const col of ["k", "id"]) assert.ok(!declared.includes(col), `variable named like ae_fx column ${col}`);
  // Every table in a FROM / UPDATE is given an alias, and every column in WHERE / SELECT / SET lists is alias.column.
  const sql = body.replace(/'(?:''|[^'])*'/g, "''");
  for (const m of sql.matchAll(/\b(?:from|update)\s+((?:public|auth|pg_temp)\.)?([a-z_]+)(\s+[a-z_]+)?/g)) {
    if (m[2] === "array") continue;
    const alias = (m[3] ?? "").trim();
    assert.ok(alias && !["where", "set", "on", "join", "loop", "then"].includes(alias), `table ${m[2]} has no alias`);
  }
  // Names Postgres requires bare are removed first: the temp table's column definitions, INSERT column lists and
  // the UPDATE's SET targets.
  const scan = sql.replace(/create temp table ([a-z_]+)\s*\([^;]*\)/g, "create temp table $1 ()")
    .replace(/insert into ([a-z_.]+)\s*\([^)]*\)/g, "insert into $1 ()")
    .replace(/update[\s\S]*?;/g, (u) => u.replace(/(\bset|,)\s+[a-z_]+\s*=/g, "$1 ="));
  const keywords = new Set(["not", "exists", "null", "true", "false", "and", "or", "select", "from", "where", "is", "in", "like", "then", "coalesce",
    "gen_random_uuid", "now", "public", "auth", "case", "when", "else", "end", "into"]);
  const bare = [];
  for (const m of scan.matchAll(/\b(where|and|or|select|,|=|<>)\s*([a-z_][a-z0-9_]*)\b(?!\s*[.(])/g)) {
    const w = m[2];
    if (keywords.has(w) || w.startsWith("v_")) continue;
    bare.push(`${m[1]} ${w}`);
  }
  assert.deepEqual(bare, [], "unqualified column references");
});
