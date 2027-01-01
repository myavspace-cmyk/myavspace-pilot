// Company branding, D4 revision 3: app side. The logo route answers only what the database answers on this request
// (no signed URL survives a switch-off or a departure; browsers must revalidate) and only ever sends a clean PNG it
// builds from stored pixels, never stored bytes; malformed pixel payloads are never served. The save action decodes
// PNG uploads, scales them to fit 256 x 256 and makes exactly one locked, versioned database call with pixels.
// Real route and action modules against the fake Supabase client; no database or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CSP_REPORT_PATH } from "../../src/lib/csp.ts";
import { deflateSync } from "node:zlib";
import { fakeSupabase } from "./support/fake-supabase.mjs";
import { GET } from "../../src/app/api/company-logo/[org]/route.ts";
import { saveBranding } from "../../src/app/team/branding-actions.ts";
import { decodePng, crc32 } from "../../src/lib/logo-check.ts";

const D = "a0000000-0000-4000-8000-00000000000d";
const hexOf = (b) => "\\x" + Buffer.from(b).toString("hex");
const RGBA = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 9, 9, 9, 255]);   // 2 x 2
const ROW = { logo_rgba: hexOf(RGBA), logo_width: 2, logo_height: 2, logo_version: 3 };
const ok = (data) => ({ data, error: null });
const on = () => { process.env.MAVS_FEATURES = "company_branding"; };
const session = (rpc) => { const sb = fakeSupabase({ rpc }); globalThis.__TEST_SESSION__ = { supabase: sb }; return sb; };
const get = (org = D, headers = {}) => GET(new Request(`https://app.test/api/company-logo/${org}?v=3`, { headers }), { params: Promise.resolve({ org }) });

test("logo route: switch off in the app means 404 and no database call", async () => {
  delete process.env.MAVS_FEATURES;
  const sb = session({ get_org_logo: ok([ROW]) });
  const r = await get();
  assert.equal(r.status, 404); assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(sb.calls.length, 0);
});

test("logo route: the database decides on every request (switched off there, not a member, left the company, error)", async () => {
  on();
  for (const [why, res] of [["database switch off or not a member: no row", ok([])], ["error", { data: null, error: { message: "x" } }],
    ["two rows", ok([ROW, { ...ROW, logo_version: 4 }])], ["version 0", ok([{ ...ROW, logo_version: 0 }])]]) {
    session({ get_org_logo: res });
    const r = await get();
    assert.equal(r.status, 404, why); assert.equal(r.headers.get("cache-control"), "no-store", why);
    assert.equal(await r.text(), "", why);
  }
});

test("logo route: a member gets a clean PNG built from the stored pixels, with headers that keep it an image", async () => {
  on();
  const sb = session({ get_org_logo: ok([ROW]) });
  const r = await get();
  assert.equal(r.status, 200);
  const body = new Uint8Array(await r.arrayBuffer());
  const back = decodePng(body);
  assert.ok(back.ok); assert.deepEqual([back.width, back.height], [2, 2]); assert.deepEqual(back.rgba, RGBA);
  const h = Object.fromEntries(r.headers);
  assert.equal(h["content-type"], "image/png");
  assert.equal(h["content-length"], String(body.length));
  assert.equal(h["cache-control"], "private, no-cache", "every use is rechecked with the server");
  assert.equal(h.etag, '"v3"');
  assert.equal(h["x-content-type-options"], "nosniff");
  assert.equal(h["content-security-policy"], "default-src 'none'; sandbox");
  assert.equal(h["cross-origin-resource-policy"], "same-origin");
  assert.deepEqual(sb.calls, [["rpc", "get_org_logo", { p_org: D, p_known_version: null }]]);
});

test("logo route: revalidation still asks the database; 304 only for the same version, after its checks", async () => {
  on();
  let sb = session({ get_org_logo: ok([{ ...ROW, logo_rgba: null }]) });
  let r = await get(D, { "if-none-match": '"v3"' });
  assert.equal(r.status, 304); assert.equal(r.headers.get("etag"), '"v3"');
  assert.deepEqual(sb.calls, [["rpc", "get_org_logo", { p_org: D, p_known_version: 3 }]]);
  sb = session({ get_org_logo: ok([]) });
  r = await get(D, { "if-none-match": '"v3"' });
  assert.equal(r.status, 404, "after leaving or a switch-off a cached copy is not confirmed; the logo disappears");
  session({ get_org_logo: ok([{ ...ROW, logo_rgba: null, logo_version: 4 }]) });
  assert.equal((await get(D, { "if-none-match": '"v3"' })).status, 404, "pixels left out without a matching version");
  for (const bad of ['W/"v3"', '"v03"', "*", '"v3", "v4"']) {
    sb = session({ get_org_logo: ok([]) });
    await get(D, { "if-none-match": bad });
    assert.equal(sb.calls[0][2].p_known_version, null, bad);
  }
});

test("negative controls: invalid pixel payloads from the database are never served", async () => {
  on();
  const cases = [
    ["one byte short", { ...ROW, logo_rgba: hexOf(RGBA.subarray(0, 15)) }],
    ["one byte long", { ...ROW, logo_rgba: hexOf(Uint8Array.from([...RGBA, 0])) }],
    ["width 0", { ...ROW, logo_width: 0, logo_rgba: "\\x" }],
    ["width 257", { ...ROW, logo_width: 257, logo_height: 1, logo_rgba: hexOf(new Uint8Array(257 * 4)) }],
    ["fractional size", { ...ROW, logo_width: 1.5 }],
    ["missing size", { ...ROW, logo_width: null }],
    ["text size", { ...ROW, logo_width: "2" }],
    ["not bytea", { ...ROW, logo_rgba: "iVBORw0KGgo=" }],
    ["odd hex", { ...ROW, logo_rgba: "\\x123" }],
  ];
  for (const [why, row] of cases) { session({ get_org_logo: ok([row]) }); assert.equal((await get()).status, 404, why); }
});

test("negative control: a PNG file stored as 'pixels' is never passed through; only a rebuilt clean PNG leaves", async () => {
  on();
  // A real PNG file, padded to look like a 16 x N pixel array of the exact length: the database accepts any byte string
  // of the right length as pixels, so the route must never send these bytes as a file.
  const file = new Uint8Array(readFileSync("tests/unit/fixtures/logos/ok-text.png"));
  const n = Math.ceil(file.length / 64), bytes = new Uint8Array(16 * n * 4); bytes.set(file);
  session({ get_org_logo: ok([{ logo_rgba: hexOf(bytes), logo_width: 16, logo_height: n, logo_version: 7 }]) });
  const r = await get();
  assert.equal(r.status, 200);
  const body = new Uint8Array(await r.arrayBuffer());
  assert.notDeepEqual(body.subarray(0, file.length), file, "not the stored file");
  assert.ok(!Buffer.from(body).includes(Buffer.from("tEXt")), "its chunks are not carried over");
  const back = decodePng(body);
  assert.ok(back.ok); assert.deepEqual([back.width, back.height], [16, n]); assert.deepEqual(back.rgba, bytes, "the bytes come back only as pixels");
});

test("logo route: only company ids, nothing else reaches the database", async () => {
  on();
  for (const org of ["../x", "a0000000-0000-4000-8000-00000000000D", "", "x".repeat(36), `${D}/..`]) {
    const sb = session({ get_org_logo: ok([ROW]) });
    assert.equal((await get(org)).status, 404, org); assert.equal(sb.calls.length, 0, org);
  }
});

test("the logo route is behind the app's request gate (src/proxy.ts): signed-in, not blocked or suspended", () => {
  const px = readFileSync("src/proxy.ts", "utf8");
  const covered = new RegExp(`^${px.match(/matcher: \["([^"]+)"\]/)[1]}$`);
  assert.ok(covered.test(`/api/company-logo/${D}`), "the proxy runs for the logo route");
  assert.ok(!covered.test("/brand/hero-live-events.webp"), "sanity: /brand/ (public landing files) is skipped");
  const publicSource = px.match(/const PUBLIC = (\[[^\]]+\]);/)[1];
  assert.match(publicSource, /,\s*CSP_REPORT_PATH\]$/);
  const pub = JSON.parse(publicSource.replace(/,\s*CSP_REPORT_PATH\]$/, ", " + JSON.stringify(CSP_REPORT_PATH) + "]"));
  assert.ok(!pub.some((p) => `/api/company-logo/${D}`.startsWith(p)), "not a signed-out path");
  assert.match(px, /if \(user && !path\.startsWith\("\/account-status"\) && !path\.startsWith\("\/auth\/"\)\) \{\s+const \{ data \} = await supabase\.rpc\("my_account_state"\);/);
});

// ---- the save action ----
const be32 = (n) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const chunk = (t, d) => { const td = Uint8Array.from([...t].map((c) => c.charCodeAt(0)).concat([...d])); return [...be32(d.length), ...td, ...be32(crc32(td))]; };
const solidPng = (w, h, rgb) => { const raw = []; for (let y = 0; y < h; y++) { raw.push(0); for (let x = 0; x < w; x++) raw.push(...rgb); }
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk("IHDR", [...be32(w), ...be32(h), 8, 2, 0, 0, 0]), ...chunk("IDAT", [...deflateSync(Uint8Array.from(raw))]), ...chunk("IEND", [])]); };
const form = (o = {}) => { const f = new FormData(); f.set("org", D); f.set("version", "4"); f.set("color", "#0E7490"); f.set("slogan", "  Sound   you can feel "); for (const [k, v] of Object.entries(o)) v === null ? f.delete(k) : f.set(k, v); return f; };
const file = (bytes, name = "logo.png") => new File([bytes], name);
async function save(f, rpc = { set_org_branding: ok(5) }) {
  const sb = session(rpc);
  try { await saveBranding(f); return { to: null, sb }; } catch (e) { return { to: String(e.message).replace(/^redirect\((.*)\) in a unit test$/, "$1"), sb }; }
}
const q = (to) => decodeURIComponent(to);

test("save: decoded pixels in one versioned database call; no file is sent or stored", async () => {
  on();
  const png = new Uint8Array(readFileSync("tests/unit/fixtures/logos/ok.png"));
  const d = decodePng(png);
  const { to, sb } = await save(form({ logo: file(png) }));
  assert.match(q(to), /msg=Branding saved/);
  assert.deepEqual(sb.calls, [["rpc", "set_org_branding", { p_org: D, p_expected_version: 4, p_color: "#0e7490", p_slogan: "Sound you can feel",
    p_logo_rgba: hexOf(d.rgba), p_logo_width: 64, p_logo_height: 40, p_clear_logo: false }]]);
  assert.ok(!sb.calls[0][2].p_logo_rgba.startsWith("\\x89504e47"), "pixels, not the PNG file");
  const clear = await save(form({ clear_logo: "1" }));
  assert.deepEqual(clear.sb.calls[0][2], { p_org: D, p_expected_version: 4, p_color: "#0e7490", p_slogan: "Sound you can feel",
    p_logo_rgba: null, p_logo_width: null, p_logo_height: null, p_clear_logo: true });
});

test("save: large PNGs are scaled to fit 256 x 256 before they are sent", async () => {
  on();
  const { sb } = await save(form({ logo: file(solidPng(600, 300, [10, 120, 200])) }));
  const a = sb.calls[0][2];
  assert.deepEqual([a.p_logo_width, a.p_logo_height], [256, 128]);
  assert.equal(a.p_logo_rgba.length, 2 + 2 * 256 * 128 * 4);
  assert.ok(Buffer.from(a.p_logo_rgba.slice(2), "hex").every((v, i) => v === [10, 120, 200, 255][i % 4]));
});

test("negative controls: malformed, oversized or non-PNG uploads and stale or malformed forms never reach the database", async () => {
  on();
  const good = solidPng(4, 4, [1, 2, 3]);
  const badCrc = Uint8Array.from(good); badCrc[40] ^= 1;
  for (const [why, f, msg] of [
    ["jpeg", form({ logo: file(readFileSync("tests/unit/fixtures/logos/bad-jpeg.jpg"), "a.jpg") }), /Upload the logo as a PNG/],
    ["webp", form({ logo: file(readFileSync("tests/unit/fixtures/logos/bad-webp.webp"), "a.webp") }), /Upload the logo as a PNG/],
    ["svg", form({ logo: file(new TextEncoder().encode("<svg><script>x</script></svg>"), "a.svg") }), /Upload the logo as a PNG/],
    ["damaged", form({ logo: file(badCrc) }), /damaged|checksum/],
    ["cut short", form({ logo: file(good.subarray(0, 40)) }), /cut short|runs past/],
    ["file too big", form({ logo: file(new Uint8Array(512 * 1024 + 1)) }), /512 KB/],
    ["image too big", form({ logo: file(solidPng(2049, 1, [0, 0, 0])) }), /at most 2048 x 2048/],
    ["both", form({ logo: file(good), clear_logo: "1" }), /not both/],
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
  const { to, sb } = await save(form({ logo: file(solidPng(4, 4, [1, 2, 3])) }), { set_org_branding: { data: null, error: new Error("Someone else changed the branding. Reload the page and try again.") } });
  assert.match(q(to), /err=Someone else changed the branding/);
  assert.equal(sb.calls.length, 1);
  delete process.env.MAVS_FEATURES;
  const off = await save(form({ logo: file(solidPng(4, 4, [1, 2, 3])) }));
  assert.equal(off.to, "/team"); assert.equal(off.sb.calls.length, 0);
});


test("dark logos use their own membership-checked route", async () => {
  on();
  const sb = session({ get_org_dark_logo: ok([ROW]) });
  const r = await GET(new Request(`https://app.test/api/company-logo/${D}?theme=dark`), { params: Promise.resolve({ org: D }) });
  assert.equal(r.status, 200);
  assert.deepEqual(sb.calls, [["rpc", "get_org_dark_logo", { p_org: D, p_known_version: null }]]);
  session({ get_org_dark_logo: ok([]) });
  assert.equal((await GET(new Request(`https://app.test/api/company-logo/${D}?theme=dark`), { params: Promise.resolve({ org: D }) })).status, 404);
});

test("save: dark logo is decoded and saved with the same versioned update", async () => {
  on();
  const { to, sb } = await save(form({ logo_themes: "1", dark_logo: file(solidPng(4, 4, [10, 20, 30])) }), { set_org_branding_themes: ok(5) });
  assert.match(q(to), /msg=Branding saved/);
  assert.equal(sb.calls.length, 1);
  assert.equal(sb.calls[0][1], "set_org_branding_themes");
  assert.equal(sb.calls[0][2].p_expected_version, 4);
  assert.equal(sb.calls[0][2].p_dark_width, 4);
  assert.equal(sb.calls[0][2].p_dark_height, 4);
  assert.equal(sb.calls[0][2].p_dark_rgba.length, 2 + 4 * 4 * 4 * 2);
  const bad = await save(form({ logo_themes: "1", dark_logo: file(new Uint8Array([1, 2, 3])) }));
  assert.equal(bad.sb.calls.length, 0);
});
