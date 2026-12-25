// Account Executive access ships disabled (MAVS_FEATURES: account_executives) until its migration is applied.
// Off: no page asks the database for ae_access, the menu items are hidden and the pages and actions refuse.
// On: today's behaviour. Renders the home page inside the REAL Shell with a fake Supabase client that records calls.
(await import("node:module")).register("./shell-support/hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let prerender, Home, AePage, AeAdminPage, aeActions, aeAdminActions, loadError = null;
try {
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  ({ default: Home } = await import("../../src/app/page.tsx"));
  ({ default: AePage } = await import("../../src/app/account-executive/page.tsx"));
  ({ default: AeAdminPage } = await import("../../src/app/admin/account-executives/page.tsx"));
  aeActions = await import("../../src/app/account-executive/actions.ts");
  aeAdminActions = await import("../../src/app/admin/account-executives/actions.ts");
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function public.ae_access" } };
async function home(aeAccess) {
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, offers: ok([]), worked_hours: ok([]),
    crew_invoices: ok([]), quotes: ok([]), quote_requests: ok([]), memberships: ok({ department: null }), profiles: ok({ role_title: null }), user_positions: ok(null) },
    rpc: { action_items: ok([]), content_live: ok([]), pilot_today: ok("2026-12-12"), is_inhouse_tech: ok(false), sees_gear: ok(false),
      my_features_off: ok([]), my_admin: ok([]), ae_access: aeAccess } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "kim@example.com" }, profile: { id: "u1", full_name: "Kim Lee" },
    membershipsError: false, freelancerOf: [], isFreelancer: false, memberships: [] };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) }));
  let h = ""; for await (const c of prelude) h += c;
  return { h, rpcs: sb.calls.filter((c) => c[0] === "rpc").map((c) => c[1]) };
}
const withFeatures = async (value, fn) => {
  const before = process.env.MAVS_FEATURES;
  if (value === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = value;
  try { return await fn(); } finally { if (before === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = before; }
};
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

test("switch off: no ae_access call and no menu item, even if the database would say yes", { skip }, () => withFeatures(undefined, async () => {
  const { h, rpcs } = await home(ok(true));
  assert.ok(!rpcs.includes("ae_access"), "ae_access must not be called while the switch is off");
  assert.ok(!h.includes('href="/account-executive"'));
}));

test("switch off: other features in MAVS_FEATURES do not turn it on", { skip }, () => withFeatures("company_branding,production_home", async () => {
  const { rpcs } = await home(ok(true));
  assert.ok(!rpcs.includes("ae_access"));
}));

test("switch on: the menu follows the database answer, and a missing function hides it", { skip }, () => withFeatures("account_executives", async () => {
  const yes = await home(ok(true));
  assert.ok(yes.rpcs.includes("ae_access"));
  assert.ok(yes.h.includes('href="/account-executive"'));
  const no = await home(ok(false));
  assert.ok(!no.h.includes('href="/account-executive"'));
  const gone = await home(missing);
  assert.ok(!gone.h.includes('href="/account-executive"'));
}));

test("switch off: both pages are not found before any database call", { skip }, () => withFeatures(undefined, async () => {
  const sb = fakeSupabase({ rpc: { ae_my_accounts: ok({ permissions: [], accounts: [] }), ae_admin_directory: ok({ staff: [], clients: [] }) } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1" }, profile: { id: "u1", full_name: "Kim Lee" }, membershipsError: false, freelancerOf: [], isFreelancer: false, memberships: [] };
  await assert.rejects(AePage({ searchParams: Promise.resolve({}) }), /notFound\(\)/);
  await assert.rejects(AeAdminPage({ searchParams: Promise.resolve({}) }), /notFound\(\)/);
  assert.equal(sb.calls.filter((c) => c[0] === "rpc").length, 0);
}));

test("switch off: the actions refuse before reaching the database", { skip }, () => withFeatures(undefined, async () => {
  await assert.rejects(aeActions.updateAeAccount(form({ client: "c", field: "notes", value: "x" })), /redirect\(\/\)/);
  await assert.rejects(aeAdminActions.saveAeStaff(form({ staff: "s", permission: "view_accounts" })), /redirect\(\/\)/);
  await assert.rejects(aeAdminActions.assignAeClient(form({ staff: "s", client: "c", assigned: "1" })), /redirect\(\/\)/);
}));
