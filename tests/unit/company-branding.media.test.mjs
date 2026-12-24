// Company logos, D4 revision 3 (#12: decoded RGBA pixels, PNG-only uploads for V1, at most 256 x 256). Checks the
// server-side decoder against Pillow's own decoding and against images built here with exact expected pixels, the
// bounds and every refusal, the scaler, the clean PNG encoder used for serving, and that the database draft enforces
// the same stored form. No database or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { decodePng, fitLogo, logoFromUpload, encodePng, validPixels, crc32, byteaToBytes, bytesToBytea,
  LOGO_FILE_MAX, LOGO_SOURCE_MAX_SIDE, LOGO_INFLATE_MAX, LOGO_MAX_SIDE } from "../../src/lib/logo-check.ts";

const DIR = "tests/unit/fixtures/logos/";
const fx = (f) => new Uint8Array(readFileSync(DIR + f));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const SQL = readFileSync("docs/plans/company-branding.migration-draft.sql", "utf8").replace(/--[^\n]*/g, "");
const err = (r) => { assert.equal(r.ok, false, JSON.stringify(r).slice(0, 200)); return r.error; };

// ---- a small PNG writer: any colour type and depth, any row filter, optional Adam7, extra chunks ----
const be32 = (n) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const chunk = (type, data = [], { badCrc = false } = {}) => {
  const td = Uint8Array.from([...type].map((c) => c.charCodeAt(0)).concat([...data]));
  return [...be32(data.length), ...td, ...be32((crc32(td) ^ (badCrc ? 1 : 0)) >>> 0)];
};
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (parts) => Uint8Array.from([...SIG, ...parts.flat()]);
const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
// samples(x, y) -> array of samples at the image's depth
function scan(w, h, ctype, depth, samples, { interlace = 0, filter = (y) => y % 5 } = {}) {
  const n = CH[ctype], bits = depth * n, bpp = Math.max(1, bits >> 3), out = [];
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, pw: w > x0 ? Math.ceil((w - x0) / dx) : 0, ph: h > y0 ? Math.ceil((h - y0) / dy) : 0 })) : [{ x0: 0, y0: 0, dx: 1, dy: 1, pw: w, ph: h }];
  for (const p of passes) {
    if (!p.pw || !p.ph) continue;
    const rb = Math.ceil((p.pw * bits) / 8); let prev = new Array(rb).fill(0);
    for (let y = 0; y < p.ph; y++) {
      const row = new Array(rb).fill(0); let bit = 0;
      for (let x = 0; x < p.pw; x++) for (const s of samples(p.x0 + x * p.dx, p.y0 + y * p.dy)) {
        if (depth === 16) { row[bit >> 3] = s >> 8; row[(bit >> 3) + 1] = s & 255; } else if (depth === 8) row[bit >> 3] = s;
        else row[bit >> 3] |= s << (8 - depth - (bit & 7));
        bit += depth;
      }
      const f = filter(y), enc = row.map((v, i) => {
        const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const pr = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (() => { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })();
        return (v - pr) & 255;
      });
      out.push(f, ...enc); prev = row;
    }
  }
  return Uint8Array.from(out);
}
function make(w, h, ctype, depth, samples, o = {}) {
  const ih = chunk("IHDR", [...be32(w), ...be32(h), depth, ctype, 0, 0, o.interlace ?? 0]);
  return png([ih, ...(o.before ?? []), chunk("IDAT", [...deflateSync(scan(w, h, ctype, depth, samples, o))]), ...(o.after ?? []), chunk("IEND")]);
}
const rgba = (w, h, f) => { const a = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.set(f(x, y), (y * w + x) * 4); return a; };
const pix = (x, y) => [x * 37 & 255, y * 53 & 255, (x * y * 7) & 255, (x + y) % 4 === 0 ? 0 : 200 + (x % 50)];

test("ground truth: every colour type decodes exactly as Pillow decodes it", () => {
  const { images } = JSON.parse(readFileSync(DIR + "truth/expected.json", "utf8"));
  assert.equal(Object.keys(images).length, 10);
  for (const [name, e] of Object.entries(images)) {
    const d = decodePng(fx(`truth/${name}.png`));
    assert.ok(d.ok, `${name}: ${d.error}`);
    assert.deepEqual([d.width, d.height], [e.width, e.height], name);
    assert.equal(sha(d.rgba), e.rgba_sha256, `${name} (${e.mode})`);
  }
});

test("exact pixels for every filter, Adam7, 16-bit, sub-byte depths and colour-key transparency", () => {
  const w = 19, h = 11, want = rgba(w, h, pix);
  for (const f of [0, 1, 2, 3, 4]) assert.deepEqual(decodePng(make(w, h, 6, 8, pix, { filter: () => f })).rgba, want, `filter ${f}`);
  assert.deepEqual(decodePng(make(w, h, 6, 8, pix, { interlace: 1 })).rgba, want, "Adam7");
  assert.deepEqual(decodePng(make(3, 2, 6, 8, pix, { interlace: 1 })).rgba, rgba(3, 2, pix), "Adam7 smaller than one block (empty passes)");
  const s16 = (x, y) => [x * 3001 % 65536, y * 7919 % 65536, 65535, x * 101 % 65536];
  assert.deepEqual(decodePng(make(w, h, 6, 16, s16, { interlace: 1 })).rgba, rgba(w, h, (x, y) => s16(x, y).map((v) => Math.round((v * 255) / 65535))), "16-bit RGBA");
  for (const [depth, scale] of [[1, 255], [2, 85], [4, 17]]) {
    const g = (x, y) => [(x + y) % (1 << depth)];
    assert.deepEqual(decodePng(make(w, h, 0, depth, g)).rgba, rgba(w, h, (x, y) => { const v = g(x, y)[0] * scale; return [v, v, v, 255]; }), `${depth}-bit grey`);
  }
  const key = [10, 20, 30];
  const rgb = (x, y) => (x + y) % 3 === 0 ? key : [x * 9, y * 9, 99];
  assert.deepEqual(decodePng(make(w, h, 2, 8, rgb, { before: [chunk("tRNS", [0, 10, 0, 20, 0, 30])] })).rgba,
    rgba(w, h, (x, y) => [...rgb(x, y), (x + y) % 3 === 0 ? 0 : 255]), "RGB colour key");
  const g16 = (x, y) => [(x + y) % 2 ? 4660 : 50000];
  assert.deepEqual(decodePng(make(4, 3, 0, 16, g16, { before: [chunk("tRNS", [0x12, 0x34])] })).rgba,
    rgba(4, 3, (x, y) => { const v = Math.round((g16(x, y)[0] * 255) / 65535); return [v, v, v, (x + y) % 2 ? 0 : 255]; }), "16-bit grey colour key");
  const pal = [255, 0, 0, 0, 255, 0, 0, 0, 255];
  assert.deepEqual(decodePng(make(5, 2, 3, 2, (x) => [x % 3], { before: [chunk("PLTE", pal), chunk("tRNS", [128])] })).rgba,
    rgba(5, 2, (x) => [...pal.slice((x % 3) * 3, (x % 3) * 3 + 3), x % 3 === 0 ? 128 : 255]), "2-bit palette, partial tRNS");
  // ancillary chunks (text, profiles, unknown lower-case) are skipped, not stored
  const meta = make(4, 3, 6, 8, pix, { before: [chunk("tEXt", [...Buffer.from("Comment\0<script>x</script>")]), chunk("iCCP", [1, 0, 0]), chunk("abCd", [9])], after: [chunk("tIME", [7, 234, 12, 19, 10, 0, 0])] });
  assert.deepEqual(decodePng(meta).rgba, rgba(4, 3, pix));
  assert.equal(logoFromUpload(fx("ok-text.png")).ok, true, "real file with a text chunk");
});

test("negative controls: malformed PNG uploads are refused", () => {
  const z = [...deflateSync(scan(10, 6, 2, 8, () => [1, 2, 3]))];
  const ih = chunk("IHDR", [...be32(10), ...be32(6), 8, 2, 0, 0, 0]);
  const cases = [
    ["bad checksum", png([ih, chunk("IDAT", z, { badCrc: true }), chunk("IEND")]), /checksum/],
    ["header checksum", png([chunk("IHDR", [...be32(10), ...be32(6), 8, 2, 0, 0, 0], { badCrc: true }), chunk("IDAT", z), chunk("IEND")]), /checksum/],
    ["corrupt deflate", png([ih, chunk("IDAT", [0x78, 0x9c, 1, 2, 3, 4, 5]), chunk("IEND")]), /does not decompress/],
    ["one row short", png([ih, chunk("IDAT", [...deflateSync(scan(10, 5, 2, 8, () => [1, 2, 3]))]), chunk("IEND")]), /does not match its size/],
    ["one byte long", png([ih, chunk("IDAT", [...deflateSync(Uint8Array.from([...scan(10, 6, 2, 8, () => [1, 2, 3]), 0]))]), chunk("IEND")]), /does not match its size/],
    ["bomb: 4 MB of zeros for 10x6", png([ih, chunk("IDAT", [...deflateSync(new Uint8Array(4 << 20))]), chunk("IEND")]), /does not decompress/],   // stopped by the bound, not after
    ["filter 5", png([ih, chunk("IDAT", [...deflateSync(Uint8Array.from(scan(10, 6, 2, 8, () => [1, 2, 3], { filter: () => 0 }).map((v, i) => i % 31 === 0 ? 5 : v)))]), chunk("IEND")]), /invalid row filter/],
    ["IDAT first", png([chunk("IDAT", z), ih, chunk("IEND")]), /header must come first/],
    ["two headers", png([ih, ih, chunk("IDAT", z), chunk("IEND")]), /header must come first, once/],
    ["unknown critical chunk", png([ih, chunk("ABCD", [1]), chunk("IDAT", z), chunk("IEND")]), /unsupported format/],
    ["split image data", png([ih, chunk("IDAT", z.slice(0, 5)), chunk("tEXt", [65, 0, 66]), chunk("IDAT", z.slice(5)), chunk("IEND")]), /one run/],
    ["no end", png([ih, chunk("IDAT", z)]), /cut short/],
    ["trailing bytes", Uint8Array.from([...png([ih, chunk("IDAT", z), chunk("IEND")]), 60, 104]), /end right after the end marker/],
    ["chunk overruns", Uint8Array.from([...SIG, ...be32(0x7fffffff), 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0]), /runs past the end/],
    ["bad depth", png([chunk("IHDR", [...be32(10), ...be32(6), 3, 2, 0, 0, 0]), chunk("IDAT", z), chunk("IEND")]), /unsupported format/],
    ["interlace 2", png([chunk("IHDR", [...be32(10), ...be32(6), 8, 2, 0, 0, 2]), chunk("IDAT", z), chunk("IEND")]), /unsupported format/],
    ["palette missing", make(4, 2, 3, 8, () => [0]), /needs a palette/],
    ["index outside palette", make(4, 2, 3, 8, () => [3], { before: [chunk("PLTE", [1, 2, 3])] }), /missing from the palette/],
    ["palette on grey", make(4, 2, 0, 8, () => [3], { before: [chunk("PLTE", [1, 2, 3])] }), /bad palette/],
    ["palette too big for 1-bit", make(4, 2, 3, 1, () => [0], { before: [chunk("PLTE", [1, 2, 3, 4, 5, 6, 7, 8, 9])] }), /bad palette/],
    ["tRNS wrong length", make(4, 2, 2, 8, () => [1, 2, 3], { before: [chunk("tRNS", [0, 1])] }), /bad transparency/],
    ["tRNS on RGBA", make(4, 2, 6, 8, () => [1, 2, 3, 4], { before: [chunk("tRNS", [0, 1, 0, 1, 0, 1])] }), /bad transparency/],
    ["tRNS after data", make(4, 2, 2, 8, () => [1, 2, 3], { after: [chunk("tRNS", [0, 1, 0, 1, 0, 1])] }), /bad transparency/],
  ];
  for (const [why, b, msg] of cases) assert.match(err(decodePng(b)), msg, why);
});

test("negative controls: not PNG (JPEG, WebP, SVG, HTML, empty) is refused for V1", () => {
  for (const f of ["bad-jpeg.jpg", "bad-webp.webp"]) assert.match(err(decodePng(fx(f))), /Upload the logo as a PNG file/, f);
  for (const s of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "<html>", "GIF89a", ""])
    assert.match(err(decodePng(new TextEncoder().encode(s))), /Upload the logo as a PNG file/, s || "empty");
});

test("negative controls: oversized files, images and decompressed data are refused before any large allocation", () => {
  assert.match(err(decodePng(new Uint8Array(LOGO_FILE_MAX + 1))), /512 KB/);
  const head = (w, h, depth = 8, ctype = 6) => png([chunk("IHDR", [...be32(w), ...be32(h), depth, ctype, 0, 0, 0]), chunk("IDAT", [...deflateSync(new Uint8Array(8))]), chunk("IEND")]);
  assert.match(err(decodePng(head(LOGO_SOURCE_MAX_SIDE + 1, 1))), /at most 2048 x 2048/);
  assert.match(err(decodePng(head(1, 100000))), /at most 2048 x 2048/);
  assert.match(err(decodePng(head(0, 5))), /at most 2048 x 2048/);
  // 2048 x 2048 at 16 bits per channel would decompress to about 32 MB: over the 16 MB bound, refused up front
  assert.ok(2048 * (1 + 2048 * 8) > LOGO_INFLATE_MAX);
  assert.match(err(decodePng(head(2048, 2048, 16, 6))), /too large to process/);
  assert.equal(LOGO_INFLATE_MAX, 16 * 1024 * 1024);
});

test("scaling: fits 256 x 256, never up, keeps aspect, edges not darkened by transparency", () => {
  const big = fitLogo({ width: 600, height: 300, rgba: rgba(600, 300, () => [10, 120, 200, 255]) });
  assert.deepEqual([big.width, big.height], [256, 128]);
  assert.ok(big.rgba.every((v, i) => v === [10, 120, 200, 255][i % 4]), "a flat colour stays exact");
  const tall = fitLogo({ width: 300, height: 2048, rgba: new Uint8Array(300 * 2048 * 4) });
  assert.deepEqual([tall.width, tall.height], [38, 256]);
  const line = fitLogo({ width: 2048, height: 1, rgba: new Uint8Array(2048 * 4) });
  assert.deepEqual([line.width, line.height], [256, 1]);
  const small = { width: 256, height: 40, rgba: rgba(256, 40, pix) };
  assert.equal(fitLogo(small), small, "already fits: unchanged");
  // alternating opaque red and fully transparent black columns: half alpha, still pure red
  const half = fitLogo({ width: 512, height: 2, rgba: rgba(512, 2, (x) => x % 2 ? [0, 0, 0, 0] : [255, 0, 0, 255]) });
  assert.deepEqual([half.width, half.height], [256, 1]);
  for (let i = 0; i < half.rgba.length; i += 4) assert.deepEqual([...half.rgba.subarray(i, i + 4)], [255, 0, 0, 128]);
  const up = logoFromUpload(make(600, 300, 2, 8, () => [1, 2, 3]));
  assert.ok(up.ok && up.width === 256 && up.height === 128 && validPixels(up));
});

test("serving: a clean PNG built from pixels, decoding back to exactly the same pixels", () => {
  for (const [w, h] of [[1, 1], [34, 34], [256, 256], [256, 1], [7, 200]]) {
    const p = { width: w, height: h, rgba: rgba(w, h, pix) };
    const out = encodePng(p);
    const back = decodePng(out);
    assert.ok(back.ok); assert.deepEqual(back.rgba, p.rgba, `${w}x${h}`);
    // exactly IHDR (8-bit RGBA, no interlace), one IDAT, IEND
    const types = []; for (let i = 8; i < out.length;) { const len = (out[i] << 24 | out[i + 1] << 16 | out[i + 2] << 8 | out[i + 3]) >>> 0; types.push(String.fromCharCode(...out.subarray(i + 4, i + 8))); i += 12 + len; }
    assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
    assert.deepEqual([...out.subarray(24, 29)], [8, 6, 0, 0, 0]);
  }
  for (const bad of [{ width: 0, height: 1, rgba: new Uint8Array(0) }, { width: 257, height: 1, rgba: new Uint8Array(257 * 4) },
    { width: 2, height: 2, rgba: new Uint8Array(15) }, { width: 2, height: 2, rgba: new Uint8Array(17) }, { width: 1.5, height: 2, rgba: new Uint8Array(12) }])
    assert.throws(() => encodePng(bad), /invalid pixels/, JSON.stringify([bad.width, bad.height, bad.rgba.length]));
});

test("stored form: exactly width x height x 4 bytes, 1-256 a side; nothing else counts as pixels", () => {
  assert.equal(LOGO_MAX_SIDE, 256);
  assert.ok(validPixels({ width: 256, height: 256, rgba: new Uint8Array(256 * 256 * 4) }));
  assert.ok(validPixels({ width: 1, height: 1, rgba: new Uint8Array(4) }));
  for (const [w, h, n] of [[0, 1, 0], [1, 0, 0], [257, 1, 1028], [1, 257, 1028], [2, 2, 15], [2, 2, 17], [2, 2, 0], [null, 2, 8], [2, undefined, 8], ["2", 2, 16], [2.5, 2, 20]])
    assert.equal(validPixels({ width: w, height: h, rgba: new Uint8Array(n) }), false, `${w} ${h} ${n}`);
  assert.equal(validPixels({ width: 1, height: 1, rgba: [1, 2, 3, 4] }), false, "not bytes");
  assert.equal(validPixels({ width: 1, height: 1, rgba: null }), false, "no bytes");
});

test("the database enforces the same stored form, NULL-safe, and never parses an image", () => {
  const con = SQL.match(/constraint org_branding_logo_pixels check \(coalesce\(([\s\S]*?), false\)\)\);/);
  assert.ok(con, "pixel constraint wrapped in coalesce(..., false): a NULL result can't pass");
  assert.match(con[1], /\(logo_rgba is null and logo_width is null and logo_height is null\)/, "no logo: all three NULL");
  assert.match(con[1], /logo_rgba is not null and logo_width is not null and logo_height is not null/, "a logo: all three present");
  assert.match(con[1], /logo_width between 1 and 256 and logo_height between 1 and 256/);
  assert.match(con[1], /octet_length\(logo_rgba\) = logo_width::bigint \* logo_height \* 4/);
  const fn = SQL.slice(SQL.indexOf("create or replace function public.set_org_branding("), SQL.indexOf("revoke all on function"));
  assert.match(fn, /coalesce\(p_logo_rgba is not null and p_logo_width is not null and p_logo_height is not null\s+and p_logo_width between 1 and 256 and p_logo_height between 1 and 256\s+and octet_length\(p_logo_rgba\) = p_logo_width::bigint \* p_logo_height \* 4, false\)/);
  assert.doesNotMatch(SQL, /get_byte|regexp_match|89504e47|\\x89|image\/png|inflate|decode\(/i, "no image parsing or files in the database");
  assert.doesNotMatch(SQL, /create (or replace )?function public\.org_logo_check/, "the revision 2 file validator is gone");
  assert.equal((SQL.match(/proname in \('set_org_branding', 'org_logo_check'\)/g) || []).length, 2, "preflight and post-check refuse any other branding writer or validator");
});

test("every fixture is accounted for", () => {
  const files = readdirSync(DIR).filter((f) => /\.(png|jpg|webp)$/.test(f)).sort();
  assert.deepEqual(files, ["bad-jpeg.jpg", "bad-webp.webp", "ok-alpha.png", "ok-palette.png", "ok-text.png", "ok.png"]);
  for (const f of files) assert.equal(logoFromUpload(fx(f)).ok, f.startsWith("ok"), f);
});

test("bytea transport: exact round trip; anything else refused", () => {
  const b = rgba(3, 2, pix);
  assert.deepEqual(byteaToBytes(bytesToBytea(b)), b);
  for (const v of [null, 42, "89504e47", "\\x8", "\\xzz", "\\x" + "00".repeat(256 * 256 * 4 + 1)]) assert.equal(byteaToBytes(v), null, String(v).slice(0, 12));
});
