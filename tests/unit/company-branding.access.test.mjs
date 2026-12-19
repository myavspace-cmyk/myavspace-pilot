// Company branding: app side of D4 findings 2 and 3. The logo route answers only what the database answers on this
// request (no signed URL survives a switch-off or a departure; browsers must revalidate), and the save action makes
// exactly one locked, versioned database call with fully validated bytes (nothing uploaded, nothing to orphan).
// Real route and action modules against the fake Supabase client; no database or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeSupabase } from "./support/fake-supabase.mjs";
import { GET } from "../../src/app/api/company-logo/[org]/route.ts";
import { saveBranding } from "../../src/app/team/branding-actions.ts";

const D = "a0000000-0000-4000-8000-00000000000d";
const PNG = new Uint8Array(readFileSync("tests/unit/fixtures/logos/ok.png"));
const hex = "\\x" + Buffer.from(PNG).toString("hex");
const ok = (data) => ({ data, error: null });
const on = () => { process.env.MAVS_FEATURES = "company_branding"; };
const session = (rpc) => { const sb = fakeSupabase({ rpc }); globalThis.__TEST_SESSION__ = { supabase: sb }; return sb; };
const get = (org = D, headers = {}) => GET(new Request(`https://app.test/api/company-logo/${org}?v=3`, { headers }), { params: Promise.resolve({ org }) });

test("logo route: switch off in the app means 404 and no database call", async () => {
  delete process.env.MAVS_FEATURES;
  const sb = session({ get_org_logo: ok([{ logo: hex, logo_type: "image/png", logo_version: 3 }]) });
  const r = await get();
  assert.equal(r.status, 404); assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(sb.calls.length, 0);
});

test("logo route: the database decides on every request (switched off there, not a member, left the company, error)", async () => {
  on();
  for (const [why, res] of [["database switch off or not a member: no row", ok([])], ["error", { data: null, error: { message: "x" } }],
    ["two rows", ok([{ logo: hex, logo_type: "image/png", logo_version: 3 }, { logo: hex, logo_type: "image/png", logo_version: 4 }])],
    ["version 0", ok([{ logo: hex, logo_type: "image/png", logo_version: 0 }])]]) {
    session({ get_org_logo: res });
    const r = await get();
    assert.equal(r.status, 404, why); assert.equal(r.headers.get("cache-control"), "no-store", why);
    assert.equal(await r.text(), "", why);
  }
});

test("logo route: a member gets the validated image with headers that keep it an image and force revalidation", async () => {
  on();
  const sb = session({ get_org_logo: ok([{ logo: hex, logo_type: "image/png", logo_version: 3 }]) });
  const r = await get();
  assert.equal(r.status, 200);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), PNG);
  const h = Object.fromEntries(r.headers);
  assert.equal(h["content-type"], "image/png");
  assert.equal(h["cache-control"], "private, no-cache", "every use is rechecked with the server");
  assert.equal(h.etag, '"v3"');
  assert.equal(h["x-content-type-options"], "nosniff");
  assert.equal(h["content-security-policy"], "default-src 'none'; sandbox");
  assert.equal(h["cross-origin-resource-policy"], "same-origin");
  assert.deepEqual(sb.calls, [["rpc", "get_org_logo", { p_org: D, p_known_version: null }]]);
});

test("logo route: revalidation still asks the database; 304 only for the same version, after its checks", async () => {
  on();
  let sb = session({ get_org_logo: ok([{ logo: null, logo_type: "image/png", logo_version: 3 }]) });
  let r = await get(D, { "if-none-match": '"v3"' });
  assert.equal(r.status, 304); assert.equal(r.headers.get("etag"), '"v3"');
  assert.deepEqual(sb.calls, [["rpc", "get_org_logo", { p_org: D, p_known_version: 3 }]]);
  // the same browser after the person left the company (or branding was switched off): the database answers nothing
  sb = session({ get_org_logo: ok([]) });
  r = await get(D, { "if-none-match": '"v3"' });
  assert.equal(r.status, 404, "a cached copy is not confirmed; the logo disappears on the next page");
  // bytes left out without a matching version: refuse rather than guess
  session({ get_org_logo: ok([{ logo: null, logo_type: "image/png", logo_version: 4 }]) });
  assert.equal((await get(D, { "if-none-match": '"v3"' })).status, 404);
  for (const bad of ['W/"v3"', '"v03"', "*", '"v3", "v4"']) {
    sb = session({ get_org_logo: ok([]) });
    await get(D, { "if-none-match": bad });
    assert.equal(sb.calls[0][2].p_known_version, null, bad);
  }
});

test("logo route: bytes that fail validation or don't match their type are never served", async () => {
  on();
  const svg = "\\x" + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("hex");
  for (const [why, row] of [["svg", { logo: svg, logo_type: "image/png", logo_version: 3 }], ["type mismatch", { logo: hex, logo_type: "image/webp", logo_version: 3 }],
    ["not bytea", { logo: "iVBORw0KGgo=", logo_type: "image/png", logo_version: 3 }], ["polyglot tail", { logo: hex + "3c68746d6c3e", logo_type: "image/png", logo_version: 3 }]]) {
    session({ get_org_logo: ok([row]) });
    assert.equal((await get()).status, 404, why);
  }
});

test("logo route: only company ids, nothing else reaches the database", async () => {
  on();
  for (const org of ["../x", "a0000000-0000-4000-8000-00000000000D", "", "x".repeat(36), `${D}/..`]) {
    const sb = session({ get_org_logo: ok([{ logo: hex, logo_type: "image/png", logo_version: 3 }]) });
    assert.equal((await get(org)).status, 404, org); assert.equal(sb.calls.length, 0, org);
  }
});

// ---- the save action ----
const form = (o = {}) => { const f = new FormData(); f.set("org", D); f.set("version", "4"); f.set("color", "#0E7490"); f.set("slogan", "  Sound   you can feel "); for (const [k, v] of Object.entries(o)) v === null ? f.delete(k) : f.set(k, v); return f; };
const file = (bytes, name = "logo.png") => new File([bytes], name);
async function save(f, rpc = { set_org_branding: ok(5) }) {
  const sb = session(rpc);
  try { await saveBranding(f); return { to: null, sb }; } catch (e) { return { to: String(e.message).replace(/^redirect\((.*)\) in a unit test$/, "$1"), sb }; }
}
const q = (to) => decodeURIComponent(to);

test("save: one versioned database call with the validated bytes; no Storage, nothing left behind", async () => {
  on();
  const { to, sb } = await save(form({ logo: file(PNG) }));
  assert.match(q(to), /msg=Branding saved/);
  assert.deepEqual(sb.calls, [["rpc", "set_org_branding", { p_org: D, p_expected_version: 4, p_color: "#0e7490", p_slogan: "Sound you can feel", p_logo: hex, p_clear_logo: false }]]);
  const clear = await save(form({ clear_logo: "1" }));
  assert.deepEqual(clear.sb.calls[0][2], { p_org: D, p_expected_version: 4, p_color: "#0e7490", p_slogan: "Sound you can feel", p_logo: null, p_clear_logo: true });
});

test("save: refused files and stale or malformed forms never reach the database", async () => {
  on();
  for (const [why, f, msg] of [
    ["svg", form({ logo: file(new TextEncoder().encode("<svg><script>x</script></svg>"), "a.svg") }), /PNG, JPEG or WebP/],
    ["metadata", form({ logo: file(readFileSync("tests/unit/fixtures/logos/bad-exif.jpg"), "a.jpg") }), /without metadata/],
    ["too big", form({ logo: file(new Uint8Array(512 * 1024 + 1)) }), /512 KB/],
    ["both", form({ logo: file(PNG), clear_logo: "1" }), /not both/],
    ["no version", form({ version: null }), /Reload the page/],
    ["bad version", form({ version: "-1" }), /Reload the page/],
    ["bad org", form({ org: "../x" }), /Reload the page/],
    ["bad colour", form({ color: "red" }), /Pick a color/]]) {
    const { to, sb } = await save(f);
    assert.match(q(to), msg, why); assert.equal(sb.calls.length, 0, why);
  }
});

test("save: the database's refusal (stale page, not an admin, switched off) is shown and nothing else happens", async () => {
  on();
  const { to, sb } = await save(form({ logo: file(PNG) }), { set_org_branding: { data: null, error: new Error("Someone else changed the branding. Reload the page and try again.") } });
  assert.match(q(to), /err=Someone else changed the branding/);
  assert.equal(sb.calls.length, 1);
  delete process.env.MAVS_FEATURES;
  const off = await save(form({ logo: file(PNG) }));
  assert.equal(off.to, "/team"); assert.equal(off.sb.calls.length, 0);
});

test("the logo route is behind the app's request gate (src/proxy.ts): signed-in, not blocked or suspended", () => {
  const px = readFileSync("src/proxy.ts", "utf8");
  const matcher = px.match(/matcher: \["([^"]+)"\]/)[1];
  const covered = new RegExp(`^${matcher}$`);
  assert.ok(covered.test(`/api/company-logo/${D}`), "the proxy runs for the logo route");
  assert.ok(!covered.test("/brand/hero-live-events.webp"), "sanity: /brand/ (public landing files) is skipped");
  const pub = JSON.parse(px.match(/const PUBLIC = (\[[^\]]+\]);/)[1]);
  assert.ok(!pub.some((p) => `/api/company-logo/${D}`.startsWith(p)), "not a signed-out path");
  assert.match(px, /if \(user && !path\.startsWith\("\/account-status"\) && !path\.startsWith\("\/auth\/"\)\) \{\s+const \{ data \} = await supabase\.rpc\("my_account_state"\);/, "account state is checked for it");
});

