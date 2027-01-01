import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const { createElement } = await import("react");
const { renderToReadableStream } = await import("react-dom/server");
const Shell = (await import("../../src/app/Shell.tsx")).default;

async function render({ admin = null, ae = false, memberships = [], freelancer = true, flags = "workstations,account_executives" } = {}) {
  const previous = process.env.MAVS_FEATURES;
  process.env.MAVS_FEATURES = flags;
  const ok = data => ({ data, error: null });
  const sb = fakeSupabase({
    user: { id: "u1" },
    tables: { profiles: ok({}), user_positions: ok(null), notifications: { count: 0 }, memberships: ok([]) },
    rpc: { my_admin: ok(admin ? [admin] : []), my_features_off: ok([]), content_live: ok([]),
      ae_access: ok(ae), sees_gear: ok(false), is_inhouse_tech: ok(false) }
  });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1" }, profile: { id: "u1" }, memberships, isFreelancer: freelancer };
  try {
    const el = await Shell({ name: "Test Person", memberships, isFreelancer: freelancer, active: "/", title: "Dashboard", children: createElement("p", null, "Home") });
    const stream = await renderToReadableStream(el);
    await stream.allReady;
    return await new Response(stream).text();
  } finally {
    if (previous === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = previous;
    delete globalThis.__TEST_SESSION__;
  }
}
test("eligible platform subaccounts appear last in both menus", async () => {
  const out = await render({ admin: { role: "super_admin", state: "ok", permissions: [] }, ae: true });
  const side = out.slice(out.indexOf('<nav class="nav"'), out.indexOf('class="foot"'));
  const drawer = out.slice(out.indexOf('class="dr-nav"'), out.indexOf('class="drawer-install"'));
  assert.match(side, /aria-label="Subaccounts"/);
  for (const menu of [side, drawer]) {
    const start = menu.lastIndexOf("Subaccounts");
    assert.ok(start >= 0);
    assert.match(menu.slice(start), /Super Admin/);
    assert.match(menu.slice(start), /Account Executive/);
    assert.ok(menu.indexOf("Dashboard") < start);
    assert.doesNotMatch(menu, /href="\/notifications"/);
  }
  assert.doesNotMatch(out, /data-testid="ws-head-m"[^]*?>Platform Administration<\/span>/);
});
test("no subaccounts heading for a freelancer without subaccount access", async () => {
  const out = await render();
  assert.doesNotMatch(out, /data-testid="ws-subaccounts"/);
  assert.doesNotMatch(out, />Subaccounts<\/span>/);
});
test("production Labor Department appears as a subaccount", async () => {
  const memberships = [{ org_id: "org1", role: "admin", orgs: { id: "org1", name: "Production Co", kind: "production" } }];
  const out = await render({ memberships, freelancer: false });
  assert.match(out, /data-testid="ws-subaccounts"[^]*?Labor Department/);
  assert.match(out, />Subaccounts<\/span>[^]*?Labor Department/);
});
