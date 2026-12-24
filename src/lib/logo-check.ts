// Company logos (company_branding), D4 revision 3. Server only.
// Uploads: PNG only. The file is fully decoded here (structure, chunk checksums, bounded decompression, every row
// filter undone) into 8-bit RGBA pixels, scaled down to fit 256 x 256, and only those pixels go to the database. The
// database checks the size and exact byte length itself, so whatever reaches it is a complete, valid image; it never
// receives, stores or returns an encoded or compressed file. Serving: a clean PNG (IHDR, one IDAT, IEND) is built
// from the stored pixels by encodePng.
import { inflateSync, deflateSync } from "node:zlib";

export const LOGO_FILE_MAX = 512 * 1024;           // upload file size
export const LOGO_SOURCE_MAX_SIDE = 2048;          // upload image size, before scaling
export const LOGO_INFLATE_MAX = 16 * 1024 * 1024;  // decompressed image data, bytes
export const LOGO_MAX_SIDE = 256;                  // stored and served
export type Pixels = { width: number; height: number; rgba: Uint8Array };
export type Decoded = { ok: true } & Pixels;
export type Bad = { ok: false; error: string };

const bad = (error: string): Bad => ({ ok: false, error });
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
// Chunks that are read. Everything else is skipped (checked, never interpreted): metadata, text, colour profiles and
// any unknown ancillary chunk are dropped, because the served file is rebuilt from pixels. Unknown critical chunks
// (upper-case first letter) are refused, as the PNG standard requires.
const USED = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

export function decodePng(b: Uint8Array): Decoded | Bad {
  if (b.length > LOGO_FILE_MAX) return bad("The logo must be 512 KB or smaller.");
  if (b.length < 8 || !SIG.every((v, k) => b[k] === v)) return bad("Upload the logo as a PNG file.");
  let i = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, sawIdat = false, endedIdat = false;
  let plte: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let first = true; ; first = false) {
    if (i + 12 > b.length) return bad("PNG: the file is cut short.");
    const len = u32(b, i);
    if (len > b.length - i - 12) return bad("PNG: a chunk runs past the end of the file.");
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return bad("PNG: damaged file.");
    if (crc32(b.subarray(i + 4, i + 8 + len)) !== u32(b, i + 8 + len)) return bad("PNG: a checksum is wrong; the file is damaged.");
    const d = b.subarray(i + 8, i + 8 + len);
    if (first !== (type === "IHDR")) return bad("PNG: the header must come first, once.");
    if (!USED.has(type) && type[0] === type[0].toUpperCase()) return bad("PNG: unsupported format.");
    if (type === "IHDR") {
      if (len !== 13) return bad("PNG: bad header.");
      w = u32(d, 0); h = u32(d, 4); depth = d[8]; ctype = d[9]; interlace = d[12];
      if (!DEPTHS[ctype]?.includes(depth) || d[10] !== 0 || d[11] !== 0 || interlace > 1) return bad("PNG: unsupported format.");
      if (w < 1 || h < 1 || w > LOGO_SOURCE_MAX_SIDE || h > LOGO_SOURCE_MAX_SIDE) return bad(`The logo can be at most ${LOGO_SOURCE_MAX_SIDE} x ${LOGO_SOURCE_MAX_SIDE} pixels.`);
    }
    if (type === "IDAT") { if (endedIdat) return bad("PNG: the image data must be in one run."); sawIdat = true; idat.push(d); }
    else if (sawIdat) endedIdat = true;
    if (type === "PLTE") {
      if (plte || sawIdat || ctype === 0 || ctype === 4 || len % 3 !== 0 || len < 3 || len > 768 || (ctype === 3 && len / 3 > 2 ** depth)) return bad("PNG: bad palette.");
      plte = d;
    }
    if (type === "tRNS") {
      const ok = ctype === 0 ? len === 2 : ctype === 2 ? len === 6 : ctype === 3 ? !!plte && len <= plte.length / 3 : false;
      if (trns || sawIdat || !ok) return bad("PNG: bad transparency.");
      trns = d;
    }
    if (type === "IEND") {
      if (len !== 0 || !sawIdat || i + 12 !== b.length) return bad("PNG: the file must end right after the end marker.");
      break;
    }
    i += 12 + len;
  }
  if (ctype === 3 && !plte) return bad("PNG: a palette image needs a palette.");

  // Bounded decompression: exactly the scanlines the header describes, never more than LOGO_INFLATE_MAX.
  const bits = depth * CHANNELS[ctype], bpp = Math.max(1, bits >> 3);
  const rowBytes = (pw: number) => Math.ceil((pw * bits) / 8);
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, pw: w > x0 ? Math.ceil((w - x0) / dx) : 0, ph: h > y0 ? Math.ceil((h - y0) / dy) : 0 }))
    : [{ x0: 0, y0: 0, dx: 1, dy: 1, pw: w, ph: h }];
  const expected = passes.reduce((n, p) => n + (p.pw && p.ph ? p.ph * (1 + rowBytes(p.pw)) : 0), 0);
  if (expected > LOGO_INFLATE_MAX) return bad("The logo is too large to process. Export it smaller (or at 8 bits per channel).");
  let raw: Buffer;
  try { raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 }); } catch { return bad("PNG: the image data does not decompress."); }
  if (raw.length !== expected) return bad("PNG: the image data does not match its size.");

  // Undo the row filters, then convert every sample to 8-bit RGBA.
  const out = new Uint8Array(w * h * 4);
  const maxv = (1 << Math.min(depth, 8)) - 1;
  const to8 = (v: number) => depth === 16 ? Math.round((v * 255) / 65535) : depth === 8 ? v : Math.round((v * 255) / maxv);
  const tGray = trns && ctype === 0 ? (trns[0] << 8) | trns[1] : -1;
  const tRgb = trns && ctype === 2 ? [(trns[0] << 8) | trns[1], (trns[2] << 8) | trns[3], (trns[4] << 8) | trns[5]] : null;
  let p = 0;
  for (const pass of passes) {
    if (!pass.pw || !pass.ph) continue;
    const rb = rowBytes(pass.pw);
    let prev = new Uint8Array(rb), cur = new Uint8Array(rb);
    for (let y = 0; y < pass.ph; y++) {
      const f = raw[p++];
      if (f > 4) return bad("PNG: invalid row filter.");
      for (let x = 0; x < rb; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0, v = raw[p + x];
        let r: number;
        if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + up; else if (f === 3) r = v + ((a + up) >> 1);
        else { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
        cur[x] = r & 0xff;
      }
      p += rb;
      const sample = (s: number) => {                      // s-th sample in the row, at the image's bit depth
        if (depth === 16) return (cur[s * 2] << 8) | cur[s * 2 + 1];
        if (depth === 8) return cur[s];
        const perByte = 8 / depth, byte = cur[Math.floor(s / perByte)], shift = 8 - depth * ((s % perByte) + 1);
        return (byte >> shift) & maxv;
      };
      const yy = pass.y0 + y * pass.dy;
      for (let x = 0; x < pass.pw; x++) {
        const o = (yy * w + pass.x0 + x * pass.dx) * 4, n = CHANNELS[ctype], s0 = x * n;
        if (ctype === 3) {
          const k = sample(s0);
          if (!plte || k * 3 + 2 >= plte.length) return bad("PNG: a pixel uses a colour missing from the palette.");
          out[o] = plte[k * 3]; out[o + 1] = plte[k * 3 + 1]; out[o + 2] = plte[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255;
        } else if (ctype === 0 || ctype === 4) {
          const g = sample(s0), v = to8(g);
          out[o] = out[o + 1] = out[o + 2] = v;
          out[o + 3] = ctype === 4 ? to8(sample(s0 + 1)) : g === tGray ? 0 : 255;
        } else {
          const r = sample(s0), g = sample(s0 + 1), bl = sample(s0 + 2);
          out[o] = to8(r); out[o + 1] = to8(g); out[o + 2] = to8(bl);
          out[o + 3] = ctype === 6 ? to8(sample(s0 + 3)) : tRgb && r === tRgb[0] && g === tRgb[1] && bl === tRgb[2] ? 0 : 255;
        }
      }
      [prev, cur] = [cur, prev];
    }
  }
  return { ok: true, width: w, height: h, rgba: out };
}

// Scale down to fit LOGO_MAX_SIDE x LOGO_MAX_SIDE (never up), averaging the covered area with alpha weighting so
// transparent pixels don't darken edges. Images that already fit are returned unchanged.
export function fitLogo(px: Pixels): Pixels {
  const { width: w, height: h } = px;
  if (w <= LOGO_MAX_SIDE && h <= LOGO_MAX_SIDE) return px;
  const s = Math.min(LOGO_MAX_SIDE / w, LOGO_MAX_SIDE / h);
  const tw = Math.max(1, Math.min(LOGO_MAX_SIDE, Math.round(w * s))), th = Math.max(1, Math.min(LOGO_MAX_SIDE, Math.round(h * s)));
  const weights = (n: number, tn: number) => Array.from({ length: tn }, (_, t) => {
    const a = (t * n) / tn, z = ((t + 1) * n) / tn, list: [number, number][] = [];
    for (let k = Math.floor(a); k < Math.min(n, Math.ceil(z)); k++) list.push([k, Math.min(z, k + 1) - Math.max(a, k)]);
    return list;
  });
  const wx = weights(w, tw), wy = weights(h, th);
  const mid = new Float64Array(tw * h * 4);                // premultiplied, horizontal pass
  for (let y = 0; y < h; y++) for (let t = 0; t < tw; t++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (const [k, f] of wx[t]) { const o = (y * w + k) * 4, al = px.rgba[o + 3] * f; r += px.rgba[o] * al; g += px.rgba[o + 1] * al; b += px.rgba[o + 2] * al; a += al; }
    const o = (y * tw + t) * 4; mid[o] = r; mid[o + 1] = g; mid[o + 2] = b; mid[o + 3] = a;
  }
  const rgba = new Uint8Array(tw * th * 4), area = (w / tw) * (h / th);
  for (let t = 0; t < th; t++) for (let x = 0; x < tw; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (const [k, f] of wy[t]) { const o = (k * tw + x) * 4; r += mid[o] * f; g += mid[o + 1] * f; b += mid[o + 2] * f; a += mid[o + 3] * f; }
    const o = (t * tw + x) * 4;
    rgba[o + 3] = Math.round(a / area);
    if (a > 0) { rgba[o] = Math.round(r / a); rgba[o + 1] = Math.round(g / a); rgba[o + 2] = Math.round(b / a); }
  }
  return { width: tw, height: th, rgba };
}

// Upload path: PNG file -> stored pixels (decoded, scaled to fit), or a message for the admin.
export function logoFromUpload(file: Uint8Array): ({ ok: true } & Pixels) | Bad {
  const d = decodePng(file);
  return d.ok ? { ok: true, ...fitLogo(d) } : d;
}

// The stored form, as the database enforces it: 1-256 pixels a side and exactly width x height x 4 bytes.
export function validPixels(p: { width: unknown; height: unknown; rgba: unknown }): p is Pixels {
  const okSide = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= LOGO_MAX_SIDE;
  return okSide(p.width) && okSide(p.height) && p.rgba instanceof Uint8Array && p.rgba.length === (p.width as number) * (p.height as number) * 4;
}

// Serving: a clean PNG built from stored pixels (8-bit RGBA, no interlace, filter 0, one IDAT, nothing else).
export function encodePng(p: Pixels): Uint8Array {
  if (!validPixels(p)) throw new Error("encodePng: invalid pixels");
  const row = p.width * 4, raw = new Uint8Array(p.height * (row + 1));
  for (let y = 0; y < p.height; y++) raw.set(p.rgba.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const c = new Uint8Array(12 + data.length), dv = new DataView(c.buffer);
    dv.setUint32(0, data.length); for (let k = 0; k < 4; k++) c[4 + k] = type.charCodeAt(k);
    c.set(data, 8); dv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length)));
    return c;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer);
  hv.setUint32(0, p.width); hv.setUint32(4, p.height); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [Uint8Array.from(SIG), chunk("IHDR", ihdr), chunk("IDAT", new Uint8Array(deflateSync(raw, { level: 9 }))), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
}

// PostgREST returns bytea as "\x<hex>"; anything else is refused. Stored logos are at most 256 x 256 x 4 bytes.
export function byteaToBytes(v: unknown): Uint8Array | null {
  if (typeof v !== "string" || v.length > 2 + 2 * LOGO_MAX_SIDE * LOGO_MAX_SIDE * 4 || !/^\\x([0-9a-f]{2})*$/i.test(v)) return null;
  return Uint8Array.from(Buffer.from(v.slice(2), "hex"));
}
export const bytesToBytea = (b: Uint8Array) => "\\x" + Buffer.from(b).toString("hex");
