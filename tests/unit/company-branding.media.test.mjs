// Company logo validation (D4 finding 1: full validation on every publication path). src/lib/logo-check.ts is run on
// real-encoder fixtures and on damaged or edge-case files built here; the database's org_logo_check (D4 migration
// draft) is checked to use the same allow-lists and limits, so a direct API call can't publish what the app refuses.
// No database or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { validateLogo, crc32, LOGO_MAX, LOGO_MAX_SIDE, PNG_CHUNKS, JPEG_MARKERS, WEBP_CHUNKS, byteaToBytes, bytesToBytea } from "../../src/lib/logo-check.ts";

const DIR = "tests/unit/fixtures/logos/";
const fx = (f) => new Uint8Array(readFileSync(DIR + f));
const SQL = readFileSync("docs/plans/company-branding.migration-draft.sql", "utf8");
const fn = SQL.slice(SQL.indexOf("create or replace function public.org_logo_check"), SQL.indexOf("create table if not exists public.org_branding ("));

// ---- tiny PNG writer (for damaged and edge cases) ----
const be32 = (n) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const chunk = (type, data = [], { badCrc = false } = {}) => {
  const td = Uint8Array.from([...type].map((c) => c.charCodeAt(0)).concat([...data]));
  return [...be32(data.length), ...td, ...be32((crc32(td) ^ (badCrc ? 1 : 0)) >>> 0)];
};
const ihdr = (w, h, depth = 8, ctype = 2, interlace = 0) => chunk("IHDR", [...be32(w), ...be32(h), depth, ctype, 0, 0, interlace]);
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
function scanlines(w, h, bpp = 3, interlace = 0, filter = 0) {
  const rows = [];
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => [w > x0 ? Math.ceil((w - x0) / dx) : 0, h > y0 ? Math.ceil((h - y0) / dy) : 0]) : [[w, h]];
  for (const [pw, ph] of passes) if (pw && ph) for (let y = 0; y < ph; y++) rows.push(filter, ...new Array(pw * bpp).fill(y & 255));
  return Uint8Array.from(rows);
}
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (parts) => Uint8Array.from([...SIG, ...parts.flat()]);
const good = (w = 10, h = 6, o = {}) => png([ihdr(w, h, 8, 2, o.interlace ?? 0), chunk("IDAT", [...deflateSync(scanlines(w, h, 3, o.interlace ?? 0))]), chunk("IEND")]);
const err = (b) => { const r = validateLogo(b); assert.equal(r.ok, false, JSON.stringify(r)); return r.error; };

test("real encoder output: every ok-* fixture is accepted with its size, every bad-* refused", () => {
  const files = readdirSync(DIR).filter((f) => /\.(png|jpg|webp)$/.test(f)).sort();
  assert.ok(files.filter((f) => f.startsWith("ok")).length >= 8 && files.filter((f) => f.startsWith("bad")).length >= 6, files.join());
  const TYPE = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
  for (const f of files) {
    const r = validateLogo(fx(f));
    if (f.startsWith("ok")) assert.deepEqual(r, { ok: true, type: TYPE[f.split(".").pop()], width: 64, height: 40 }, f);
    else assert.equal(r.ok, false, f);
  }
  assert.match(err(fx("bad-text.png")), /tEXt chunks are not allowed/);
  for (const f of ["bad-exif.jpg", "bad-icc.jpg", "bad-comment.jpg"]) assert.match(err(fx(f)), /metadata .* not allowed/, f);
  assert.match(err(fx("bad-anim.webp")), /animation/);
  assert.match(err(fx("bad-trailing.jpg")), /end right after the end marker/);
});

test("PNG: complete decompression with exact scanline accounting", () => {
  assert.deepEqual(validateLogo(good()), { ok: true, type: "image/png", width: 10, height: 6 });
  assert.equal(validateLogo(good(13, 11, { interlace: 1 })).ok, true, "Adam7 interlaced");
  // image data split over several IDAT chunks is fine
  const z = [...deflateSync(scanlines(10, 6))];
  assert.equal(validateLogo(png([ihdr(10, 6), chunk("IDAT", z.slice(0, 7)), chunk("IDAT", z.slice(7)), chunk("IEND")])).ok, true);
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", z, { badCrc: true }), chunk("IEND")])), /checksum/);
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", [0x78, 0x9c, 1, 2, 3, 4, 5]), chunk("IEND")])), /does not decompress/);
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", [...deflateSync(scanlines(10, 5))]), chunk("IEND")])), /does not match its size/, "one row short");
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", [...deflateSync(Uint8Array.from([...scanlines(10, 6), 0]))]), chunk("IEND")])), /does not match its size/, "one byte long");
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", [...deflateSync(scanlines(10, 6, 3, 0, 5))]), chunk("IEND")])), /invalid row filter/);
  // a bomb: tiny header, huge stream; decompression stops one byte past the expected size
  assert.match(err(png([ihdr(4, 4), chunk("IDAT", [...deflateSync(new Uint8Array(4 * 1024 * 1024))]), chunk("IEND")])), /does not (decompress|match)/);
});

test("PNG: structure, chunk allow-list, ordering, trailing bytes and size bounds", () => {
  const z = [...deflateSync(scanlines(10, 6))];
  assert.match(err(png([chunk("IDAT", z), ihdr(10, 6), chunk("IEND")])), /header must come first/);
  assert.match(err(png([ihdr(10, 6), ihdr(10, 6), chunk("IDAT", z), chunk("IEND")])), /header must come first, once/);
  for (const t of ["tEXt", "zTXt", "iTXt", "iCCP", "eXIf", "acTL", "fdAT", "sPLT", "caNv"]) assert.match(err(png([ihdr(10, 6), chunk(t, [1, 2, 3]), chunk("IDAT", z), chunk("IEND")])), /not allowed/, t);
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", z), chunk("gAMA", [0, 0, 0xb1, 0x8f]), chunk("IEND")])), /nothing but image data/, "ancillary after data");
  assert.match(err(png([ihdr(10, 6), chunk("IDAT", z)])), /cut short/, "no IEND");
  assert.match(err(Uint8Array.from([...good(), 0x3c, 0x68])), /end right after the end marker/, "polyglot tail");
  assert.match(err(png([ihdr(10, 6, 8, 3), chunk("IDAT", [...deflateSync(scanlines(10, 6, 1))]), chunk("IEND")])), /needs a palette/);
  assert.match(err(png([ihdr(10, 6, 3, 2), chunk("IDAT", z), chunk("IEND")])), /unsupported format/, "bad depth for RGB");
  assert.match(err(png([ihdr(10, 6, 8, 2, 2), chunk("IDAT", z), chunk("IEND")])), /unsupported format/, "unknown interlace");
  assert.equal(validateLogo(good(LOGO_MAX_SIDE, 1)).ok, true, "2048 wide is allowed");
  assert.match(err(good(LOGO_MAX_SIDE + 1, 1)), /at most 2048 x 2048/);
  assert.match(err(png([ihdr(0, 6), chunk("IDAT", z), chunk("IEND")])), /at most 2048 x 2048/, "zero width");
  assert.match(err(png([ihdr(100000, 100000), chunk("IDAT", z), chunk("IEND")])), /at most 2048 x 2048/, "decompression bomb header");
  assert.match(err(new Uint8Array(LOGO_MAX + 1)), /512 KB/);
  const bigLen = Uint8Array.from([...SIG, ...be32(0x7fffffff), 0x49, 0x48, 0x44, 0x52]);
  assert.match(err(bigLen), /cut short|runs past/);
});

test("JPEG: segment walk, fill bytes, restart markers, scans and the end marker", () => {
  const j = fx("ok.jpg");
  const sos = j.findIndex((v, i) => v === 0xff && j[i + 1] === 0xda);
  // fill bytes before a marker are allowed
  const filled = Uint8Array.from([...j.slice(0, sos), 0xff, 0xff, ...j.slice(sos)]);
  assert.equal(validateLogo(filled).ok, true);
  // restart markers and stuffed bytes inside the scan are not mistaken for the end
  const end = j.length - 2;
  const rst = Uint8Array.from([...j.slice(0, end), 0xff, 0xd0, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]);
  assert.equal(validateLogo(rst).ok, true);
  assert.equal(validateLogo(fx("ok-progressive.jpg")).ok, true, "several scans");
  assert.match(err(j.slice(0, sos + 30)), /cut short/);
  assert.match(err(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])), /end right after the end marker/, "no image");
  assert.match(err(Uint8Array.from([0xff, 0xd8, 0xff, 0xc3, 0, 11, 8, 0, 10, 0, 10, 1, 1, 0x11, 0])), /unsupported format/, "lossless JPEG");
  assert.match(err(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0])), /unsupported format/, "scan before frame");
  // dimensions come from the frame header
  const sof = j.findIndex((v, i) => v === 0xff && j[i + 1] === 0xc0);
  const wide = Uint8Array.from(j); wide[sof + 7] = 0x08; wide[sof + 8] = 0x01;            // width 2049
  assert.match(err(wide), /at most 2048 x 2048/);
});

test("WebP: one still image, exact RIFF size, no animation or metadata", () => {
  const w = fx("ok-lossy.webp");
  const grown = Uint8Array.from([...w, 0, 0]);
  assert.match(err(grown), /size does not match/);
  const riff = (chunks) => { const body = [0x57, 0x45, 0x42, 0x50, ...chunks.flat()]; const n = body.length; return Uint8Array.from([0x52, 0x49, 0x46, 0x46, n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24, ...body]); };
  const wc = (t, d) => [...[...t].map((c) => c.charCodeAt(0)), d.length & 255, d.length >> 8 & 255, 0, 0, ...d, ...(d.length % 2 ? [0] : [])];
  const vp8l = (cw, ch) => { const a = cw - 1, b = ch - 1; return [0x2f, a & 255, ((a >> 8) & 0x3f) | ((b & 3) << 6), (b >> 2) & 255, (b >> 10) & 0x0f, 0, 0]; };
  assert.deepEqual(validateLogo(riff([wc("VP8L", vp8l(5, 7))])), { ok: true, type: "image/webp", width: 5, height: 7 });
  assert.match(err(riff([wc("VP8L", vp8l(2049, 7))])), /at most 2048 x 2048/);
  for (const t of ["ANIM", "ANMF", "EXIF", "XMP ", "ICCP"]) assert.match(err(riff([wc("VP8L", vp8l(5, 7)), wc(t, [1, 2])])), /animation, metadata/, t);
  assert.match(err(riff([wc("VP8L", vp8l(5, 7)), wc("VP8L", vp8l(5, 7))])), /unsupported or damaged/, "two images");
  const vp8x = (flags, cw, ch) => [flags, 0, 0, 0, (cw - 1) & 255, (cw - 1) >> 8 & 255, 0, (ch - 1) & 255, (ch - 1) >> 8 & 255, 0];
  assert.equal(validateLogo(riff([wc("VP8X", vp8x(0x10, 5, 7)), wc("VP8L", vp8l(5, 7))])).ok, true, "extended lossless with alpha flag");
  assert.match(err(riff([wc("VP8X", vp8x(0x02, 5, 7)), wc("VP8L", vp8l(5, 7))])), /animation, metadata/, "animation flag");
  assert.match(err(riff([wc("VP8X", vp8x(0x10, 6, 7)), wc("VP8L", vp8l(5, 7))])), /damaged/, "canvas differs from image");
});

test("not an image: SVG, HTML, scripts, empty files", () => {
  for (const s of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "<html><script>x</script>", "GIF89a", "%PDF-1.7", ""])
    assert.match(err(new TextEncoder().encode(s)), /Upload a PNG, JPEG or WebP logo/, s || "empty");
});

test("the database applies the same rules (org_logo_check): allow-lists, limits and refusals match this file", () => {
  const hex = (t) => [...t].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  const list = (re) => [...fn.match(re)[1].matchAll(/'([0-9a-f]+)'/g)].map((m) => m[1]);
  assert.deepEqual(list(/v_t not in \(('49484452'[^)]*)\)/).sort(), PNG_CHUNKS.map(hex).sort(), "PNG chunks");
  assert.deepEqual(list(/v_t not in \(('56503820'[^)]*)\)/).sort(), WEBP_CHUNKS.map(hex).sort(), "WebP chunks");
  const markers = fn.match(/if v_m not in \(([0-9, ]+)\) then/)[1].split(",").map((s) => Number(s.trim())).sort((a, b) => a - b);
  assert.deepEqual(markers, [...JPEG_MARKERS].sort((a, b) => a - b), "JPEG markers");
  assert.match(fn, /if v_n > 524288 then raise exception 'The logo must be 512 KB or smaller\.'/); assert.equal(LOGO_MAX, 524288);
  assert.match(fn, /v_w > 2048 or v_h > 2048 then raise exception 'The logo must be at most 2048 x 2048 pixels\.'/); assert.equal(LOGO_MAX_SIDE, 2048);
  for (const s of ["v_i + 12 <> v_n", "v_i + 2 <> v_n", "<> v_n - 8"]) assert.ok(fn.includes(s), `exact end: ${s}`);
  assert.match(fn, /v_idat and v_t not in \('49444154', '49454e44'\)/, "only image data after image data");
  assert.match(fn, /v_names not in \('56503820', '5650384c', '56503858,56503820', '56503858,414c5048,56503820', '56503858,5650384c'\)/);
  assert.match(fn, /language plpgsql immutable set search_path = ''/);
  assert.doesNotMatch(fn, /security definer|from public\.|insert |update |delete /i, "pure: no table access");
  // and every write, by any role, is checked again by the table itself
  assert.match(SQL, /constraint org_branding_logo_valid check \(logo is null or public\.org_logo_check\(logo\) = logo_type\)/);
  assert.match(SQL, /if p_logo is not null then v_type := public\.org_logo_check\(p_logo\); end if;/, "the save function validates");
});

test("bytea transport: exact round trip; anything else refused", () => {
  const b = good();
  assert.deepEqual(byteaToBytes(bytesToBytea(b)), b);
  for (const v of [null, 42, "89504e47", "\\x8", "\\xzz", "\\x" + "00".repeat(LOGO_MAX + 1)]) assert.equal(byteaToBytes(v), null, String(v).slice(0, 12));
});
