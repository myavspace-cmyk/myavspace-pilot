import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const read = (p) => readFileSync(p, "utf8");
const shell = read("src/app/Shell.tsx");
const body = shell.slice(shell.indexOf("export default async function Shell("), shell.indexOf("async function loadBrand("));

test("instant feedback: a loading screen shows the moment a link is tapped", () => {
  const l = read("src/app/loading.tsx");
  assert.match(l, /role="status" aria-live="polite"/);
  assert.match(l, /Loading…/);
  const css = read("src/app/page-loading.css");
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(css, /#8208c9/i, "brand color comes from tokens, not a hard-coded value");
});

test("one sign-in check per request, still verified by the auth server", () => {
  const s = read("src/lib/session.ts");
  assert.match(s, /export const sessionUser = cache\(async \(\) => \{\s*const supabase = await createClient\(\);\s*const \{ data: \{ user \} \} = await supabase\.auth\.getUser\(\);/);
  assert.match(s, /const \{ supabase, user \} = await sessionUser\(\);\s*if \(!user\) redirect\("\/login"\);/);
  assert.match(body, /const \{ supabase: sb, user \} = await sessionUser\(\);/);
  assert.doesNotMatch(body, /auth\.getUser\(\)/, "the shell no longer asks a second time");
});

test("the shell's reads start early and run together, not one after another", () => {
  const s = read("src/lib/session.ts");
  assert.match(s, /if \(shell\) userShellData\(supabase, user\.id\)\.catch\(\(\) => undefined\);/);
  for (const f of ["src/app/team/access/actions.ts", "src/app/quiz/actions.ts"]) assert.match(read(f), /requireUser\(\{ shell: false \}\)/, f);
  // In the shell: the shared lookup, one combined step, and nothing else waits on the database.
  const waits = [...body.matchAll(/await ([^;\n]{0,60})/g)].map((m) => m[1]);
  assert.deepEqual(waits.map((w) => w.split("(")[0]), ["sessionUser", "Promise.all", "import"]);
  assert.doesNotMatch(body, /await sb\./);
  // Every per-user read the shell used to make is still made (same queries, same permission checks in the database).
  const sd = read("src/lib/shell-data.ts");
  assert.match(sd, /export const userShellData = cache\(async \(sb: SupabaseClient, userId: string\) =>/);
  for (const q of ['from("profiles")', 'from("user_positions")', 'rpc("my_admin")', 'rpc("my_features_off")', 'rpc("content_live"', 'rpc("ae_access")',
    "isEmailVerified(sb)", 'rpc("my_test_account")', 'from("notifications")', 'from("memberships")', 'rpc("my_menu_prefs")']) assert.ok(sd.includes(q), q);
  for (const q of ['rpc("company_admin_orgs")', 'rpc("sees_gear"', 'rpc("is_inhouse_tech"', "loadBrand(sb, memberships", "loadUiSettings()"]) assert.ok(body.includes(q), q);
});

test("middleware: skipped only for public images and icons; pages, APIs, the personal favicon and the manifest keep it", () => {
  const p = read("src/proxy.ts");
  const m = p.match(/matcher: \["(.+)"\]/)[1].replace(/\\\\/g, "\\");
  const re = new RegExp("^" + m + "$");
  for (const path of ["/", "/settings", "/admin", "/admin/comms", "/api/notifications/unread", "/api/account-favicon", "/manifest.webmanifest", "/login", "/messages"])
    assert.ok(re.test(path), "runs on " + path);
  for (const path of ["/brand-logo/header.png", "/app-icons/192", "/api/platform-logo", "/api/company-signin-logo/acme", "/sw.js", "/brand/logo.png", "/_next/static/x.js"])
    assert.ok(!re.test(path), "skips " + path);
  // Guard: nothing else may start with a skipped prefix (that would silently lose the checks).
  const routes = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const x = join(d, f); if (statSync(x).isDirectory()) walk(x); else if (/^(page|route)\.tsx?$/.test(f)) routes.push("/" + d.replace(/^src\/app\/?/, "")); } };
  walk("src/app");
  const skipped = routes.filter((r) => !re.test(r.replace(/\[[^\]]+\]/g, "x")));
  assert.deepEqual(skipped.sort(), ["/api/company-signin-logo/[slug]", "/api/platform-logo", "/app-icons/[size]", "/brand-logo/[file]"]);
});

test("public logos and icons are cached at the edge; personal and admin ones are not", () => {
  assert.match(read("src/app/brand-logo/[file]/route.ts"), /"Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600"/);
  const pl = read("src/app/api/platform-logo/route.ts");
  assert.match(pl, /const publicHeaders = \{ \.\.\.headers, "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable"/);
  assert.match(pl, /"Cache-Control": "private, no-store", "Vary": "Cookie"/, "menu/admin logos stay private");
  assert.match(read("src/app/api/company-signin-logo/[slug]/route.ts"), /"Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600"/);
  const ic = read("src/app/app-icons/[size]/route.tsx");
  assert.match(ic, /\? "public, max-age=31536000, s-maxage=31536000, immutable" : "public, max-age=300, s-maxage=300";/);
  assert.doesNotMatch(ic, /"Cache-Control": "no-store"/);
  assert.match(read("src/app/api/account-favicon/route.ts"), /"Cache-Control": "private, no-store", "Vary": "Cookie"/, "personal favicon unchanged");
});
