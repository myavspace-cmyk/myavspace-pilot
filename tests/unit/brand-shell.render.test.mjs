// The REAL Shell applies the custom accent: from the active company or the person's own choice, never on admin pages,
// never when the flag is off, and only as derived hex values.
(await import("node:module")).register("./shell-support/hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let prerender, Shell, loadError = null;
try { ({ prerenderToNodeStream: prerender } = await import("react-dom/static")); ({ default: Shell } = await import("../../src/app/Shell.tsx")); } catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;
const ok = (d) => ({ data: d, error: null });
const M = [{ org_id: "P", role: "member", orgs: { id: "P", name: "Northwind", kind: "production" } }];
async function shell({ on = true, me = { accent_source: "company", accent_color: null }, org = { accent_color: "#2E7D32" }, active = "/", memberships = M } = {}) {
  const sb = fakeSupabase({ tables: { profiles: ok(me), orgs: ok(org), memberships: ok([]), labor_roster: ok([]), notifications: { data: null, count: 0, error: null } },
    rpc: { feature_on: on === null ? { data: null, error: { message: "x" } } : ok(on), content_live: ok([]), my_features_off: ok([]), my_admin: ok([]), is_inhouse_tech: ok(false) } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1" } };
  const { prelude } = await prerender(await Shell({ name: "Kim", memberships, isFreelancer: false, active, children: null }));
  let h = ""; for await (const c of prelude) h += c; return h;
}
const accent = (h) => /--accent:(#[0-9A-F]{6})/.exec(h)?.[1] ?? null;
test("Shell accent: company color from the active company; personal choice wins; brand choice and flag off -> none", { skip }, async () => {
  assert.equal(accent(await shell()), "#2E7D32");
  assert.match(await shell(), /<div class="app" data-accent="">/);
  assert.equal(accent(await shell({ me: { accent_source: "personal", accent_color: "#1E88E5" } })), "#1E88E5");
  assert.equal(accent(await shell({ me: { accent_source: "brand", accent_color: "#1E88E5" } })), null);
  assert.equal(accent(await shell({ on: false })), null); assert.equal(accent(await shell({ on: null })), null, "flag check error");
  assert.equal(accent(await shell({ memberships: [] })), null, "personal workspace: no company color");
});
test("Shell accent: never on admin pages; unreadable stored colors ignored", { skip }, async () => {
  assert.equal(accent(await shell({ active: "/admin/plans" })), null);
  assert.equal(accent(await shell({ org: { accent_color: "#FFFF00" } })), null);
  assert.doesNotMatch(await shell({ active: "/admin" }), /data-accent/);
});
