// Test accounts for admins: static checks of the migration, edge function and app wiring.
// Behaviour against a database: tests/db/test-accounts/run.sh (31 checks on a throwaway local PostgreSQL).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEST_KEYS, TEST_ABOUT } from "../../src/lib/test-accounts.ts";

const sql = readFileSync("supabase/migrations/20261230020000_test_accounts.sql", "utf8");
const fn = readFileSync("supabase/functions/test-accounts/index.ts", "utf8");
const actions = readFileSync("src/app/admin/test-accounts/actions.ts", "utf8");
const page = readFileSync("src/app/admin/test-accounts/page.tsx", "utf8");
const shell = readFileSync("src/app/Shell.tsx", "utf8");
const nav = readFileSync("src/app/admin/AdminNav.tsx", "utf8");
const code = (s) => s.replace(/^\s*--.*$/gm, "");

test("one sample account per workstation, with reserved example.com addresses", () => {
  assert.deepEqual([...TEST_KEYS], ["freelancer", "staff", "labor_provider", "production", "labor_department", "event_planner"]);
  for (const k of TEST_KEYS) assert.ok(TEST_ABOUT[k], k);
  const emails = [...sql.matchAll(/'(mavs-test-[a-z]+@example\.com)'/g)].map((m) => m[1]);
  assert.equal(new Set(emails).size, 6);
  assert.match(sql, /check \(ws_key in \('freelancer', 'staff', 'labor_provider', 'production', 'labor_department', 'event_planner'\)\)/);
});

test("setup is Super Admin only; switching is Super Admin or Support; both fresh and audited", () => {
  const auth = code(sql).split("function public.test_account_authorize(")[1].split("$$;")[0];
  assert.match(auth, /if p_action = 'setup' then\s+perform public\.admin_require_super\(true\);/);
  assert.match(auth, /elsif p_action = 'switch' then\s+perform public\.admin_require_fresh\('support'\);/);
  assert.match(auth, /admin_audit_write\('test_accounts\.setup'/);
  assert.match(auth, /admin_audit_write\('test_accounts\.switch', 'user'/);
  assert.match(auth, /join public\.test_accounts t on t\.ws_key = x\.ws_key where x\.ws_key = p_key/, "only catalog accounts");
});

test("the service key stays in Supabase, and the function only ever signs in to sample addresses", () => {
  assert.match(fn, /Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
  assert.ok(!/SERVICE_ROLE/.test(actions + page + shell), "no service key in the website");
  assert.match(fn, /asCaller\.rpc\("test_account_authorize"/);
  assert.ok(fn.indexOf('asCaller.rpc("test_account_authorize"') < fn.indexOf("createClient(URL_, SERVICE"), "authorize before using the service key");
  assert.equal((fn.match(/\^mavs-test-\[a-z\]\+@example\\\.com\$/g) ?? []).length, 2);
  assert.match(fn, /createUser\(\{ email: m\.email, email_confirm: true \}\)/, "no password");
  assert.match(sql, /grant execute on function public\.test_account_finish\(text, uuid, uuid\) to service_role;/);
  assert.match(sql, /revoke execute on function public\.test_account_catalog\(\), public\.is_test_user\(uuid\), public\.is_test_org\(uuid\), public\.trg_test_email_skip\(\),\n  public\.test_account_finish\(text, uuid, uuid\) from public, anon, authenticated;/);
});

test("kept away from real people: unlisted, undiscoverable, hidden items, no email", () => {
  assert.match(sql, /insert into public\.orgs \(name, kind, listed\) values \('Test Production Co', 'production', false\)/);
  assert.match(sql, /discoverable = false/);
  for (const [t, col] of [["jobs", "org_id"], ["classes", "org_id"], ["posts", "org_id"], ["gigs", "labor_org"]])
    assert.match(sql, new RegExp(`create policy ${t}_test_isolation on public\\.${t} as restrictive for select to authenticated using \\(public\\.test_visible\\(${col}\\)\\);`));
  assert.equal((code(sql).match(/and public\.test_visible\(o\.id\)/g) ?? []).length, 2, "open_gigs and list_classes filtered");
  assert.match(sql, /before insert on public\.email_outbox for each row execute function public\.trg_test_email_skip\(\)/);
});

test("switching leaves the admin session first; app pieces stay off without the switch", () => {
  assert.ok(actions.indexOf('sb.auth.signOut({ scope: "local" })') < actions.indexOf("sb.auth.verifyOtp("));
  assert.match(actions, /type: "magiclink"/);
  assert.equal((actions.match(/if \(!featureOn\("test_accounts"\)\) redirect\("\/"\);/g) ?? []).length, 2);
  assert.match(page, /if \(!featureOn\("test_accounts"\)\) notFound\(\);/);
  assert.match(nav, /href: "\/admin\/test-accounts", icon: "users", ok: \(p, s\) => \(s \|\| p\.includes\("support"\)\) && featureOn\("test_accounts"\)/);
  assert.match(readFileSync("src/lib/shell-data.ts", "utf8"), /featureOn\("test_accounts"\) \? sb\.rpc\("my_test_account"\) : none,/);
  assert.match(shell, /data-testid="test-account-banner"/);
});

test("fix: sample invites are marked independent (pilot_invites_check needs a company, independent or platform admin)", () => {
  const fix = readFileSync("supabase/migrations/20261230030000_test_accounts_invite_fix.sql", "utf8");
  assert.match(fix, /insert into public\.pilot_invites \(email, full_name, invited_by, independent\)\n      select x\.email, x\.full_name, auth\.uid\(\), true from public\.test_account_catalog\(\) x/);
  assert.match(fix, /perform public\.admin_require_super\(true\);/);
  assert.match(fix, /perform public\.admin_require_fresh\('support'\);/);
  assert.match(readFileSync("tests/db/test-accounts/stubs.sql", "utf8"), /check \(org_id is not null or freelancer_of is not null or platform_admin or independent\)/);
});
