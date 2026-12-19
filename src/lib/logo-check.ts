// Company logo validation (company_branding). Server only: used by the save action before the database and by the
// logo route before serving. The database applies the same structural rules itself (public.org_logo_check in the D4
// migration draft) to every logo it is given, so a direct API call cannot publish what this file would refuse.
// On top of those rules this file checks PNG chunk checksums and fully decompresses PNG image data, with exact
// scanline accounting and valid filter bytes; the database cannot decompress.
//
// Accepted: PNG, baseline or progressive JPEG, and WebP (lossy, lossless, or lossy with alpha). No SVG (script), no
// animation, no embedded metadata, text, colour profiles or trailing bytes. At most 512 KB and 2048 x 2048 pixels.
import { inflateSync } from "node:zlib";

export const LOGO_MAX = 512 * 1024;
export const LOGO_MAX_SIDE = 2048;
export type LogoType = "image/png" | "image/jpeg" | "image/webp";
export type LogoOk = { ok: true; type: LogoType; width: number; height: number };
export type LogoBad = { ok: false; error: string };
export type LogoResult = LogoOk | LogoBad;

// Chunk, marker and WebP chunk allow-lists. tests/unit/company-branding.media.test.mjs checks the SQL uses the same.
export const PNG_CHUNKS = ["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "pHYs", "bKGD", "IDAT", "IEND"] as const;
export const JPEG_MARKERS = [0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd, 0xe0, 0xee, 0xd9] as const; // SOF0-2 DHT SOS DQT DRI APP0 APP14 EOI
export const WEBP_CHUNKS = ["VP8 ", "VP8L", "VP8X", "ALPH"] as const;

const bad = (error: string): LogoBad => ({ ok: false, error });
const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const le32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0);
const ascii = (b: Uint8Array, i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const at = (b: Uint8Array, i: number, sig: number[]) => sig.every((v, k) => b[i + k] === v);

function sized(type: LogoType, width: number, height: number): LogoResult {
  if (width < 1 || height < 1 || width > LOGO_MAX_SIDE || height > LOGO_MAX_SIDE)
    return bad(`The logo must be at most ${LOGO_MAX_SIDE} x ${LOGO_MAX_SIDE} pixels.`);
  return { ok: true, type, width, height };
}

export function validateLogo(b: Uint8Array): LogoResult {
  if (b.length > LOGO_MAX) return bad("The logo must be 512 KB or smaller.");
  if (b.length >= 8 && at(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return png(b);
  if (b.length >= 3 && at(b, 0, [0xff, 0xd8, 0xff])) return jpeg(b);
  if (b.length >= 12 && at(b, 0, [0x52, 0x49, 0x46, 0x46]) && at(b, 8, [0x57, 0x45, 0x42, 0x50])) return webp(b);
  return bad("Upload a PNG, JPEG or WebP logo.");
}

// ---- PNG ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

function png(b: Uint8Array): LogoResult {
  let i = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, sawIdat = false, plte = false;
  const idat: Uint8Array[] = [];
  for (let first = true; ; first = false) {
    if (i + 12 > b.length) return bad("PNG: the file is cut short.");
    const len = u32(b, i);
    if (len > b.length - i - 12) return bad("PNG: a chunk runs past the end of the file.");
    const type = ascii(b, i + 4);
    if (!(PNG_CHUNKS as readonly string[]).includes(type)) return bad(`PNG: ${/^[A-Za-z]{4}$/.test(type) ? type : "unknown"} chunks are not allowed. Export the logo without metadata.`);
    if (crc32(b.subarray(i + 4, i + 8 + len)) !== u32(b, i + 8 + len)) return bad("PNG: a checksum is wrong; the file is damaged.");
    const d = b.subarray(i + 8, i + 8 + len);
    if (first !== (type === "IHDR")) return bad("PNG: the header must come first, once.");
    if (type === "IHDR") {
      if (len !== 13) return bad("PNG: bad header.");
      w = u32(d, 0); h = u32(d, 4); depth = d[8]; ctype = d[9]; interlace = d[12];
      if (!DEPTHS[ctype]?.includes(depth) || d[10] !== 0 || d[11] !== 0 || interlace > 1) return bad("PNG: unsupported format.");
    }
    if (sawIdat && type !== "IDAT" && type !== "IEND") return bad("PNG: nothing but image data may follow the image data.");
    if (type === "PLTE") { if (plte || ctype === 0 || ctype === 4 || len % 3 !== 0 || len < 3 || len > 768) return bad("PNG: bad palette."); plte = true; }
    if (type === "IDAT") { sawIdat = true; idat.push(d); }
    if (type === "IEND") {
      if (len !== 0 || !sawIdat || i + 12 !== b.length) return bad("PNG: the file must end right after the end marker.");
      break;
    }
    i += 12 + len;
  }
  if (ctype === 3 && !plte) return bad("PNG: a palette image needs a palette.");
  const s = sized("image/png", w, h);
  if (!s.ok) return s;
  // Complete decompression: the image data must inflate to exactly the scanlines the header describes, every row
  // starting with a valid filter type (0-4).
  const bits = depth * CHANNELS[ctype];
  const rowBytes = (pw: number) => Math.ceil((pw * bits) / 8);
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => [w > x0 ? Math.ceil((w - x0) / dx) : 0, h > y0 ? Math.ceil((h - y0) / dy) : 0]) : [[w, h]];
  const expected = passes.reduce((n, [pw, ph]) => n + (pw && ph ? ph * (1 + rowBytes(pw)) : 0), 0);
  let raw: Buffer;
  try { raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 }); } catch { return bad("PNG: the image data does not decompress."); }
  if (raw.length !== expected) return bad("PNG: the image data does not match its size.");
  let p = 0;
  for (const [pw, ph] of passes) {
    if (!pw || !ph) continue;
    for (let y = 0; y < ph; y++) { if (raw[p] > 4) return bad("PNG: invalid row filter."); p += 1 + rowBytes(pw); }
  }
  return s;
}

// ---- JPEG ---- (segment walk; entropy-coded data scanned to the next real marker; ends exactly at EOI)
function jpeg(b: Uint8Array): LogoResult {
  let i = 2, w = 0, h = 0, sof = false, scans = 0;
  for (;;) {
    if (i + 2 > b.length) return bad("JPEG: the file is cut short.");
    if (b[i] !== 0xff) return bad("JPEG: damaged file.");
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }                                      // fill byte
    if (!(JPEG_MARKERS as readonly number[]).includes(m)) return bad(m >= 0xe1 && m <= 0xef || m === 0xfe
      ? "JPEG: embedded metadata (EXIF, colour profile, comments) is not allowed. Export the logo without metadata."
      : "JPEG: unsupported format (use baseline or progressive).");
    if (m === 0xd9) {                                                          // EOI
      if (!scans || i + 2 !== b.length) return bad("JPEG: the file must end right after the end marker.");
      break;
    }
    if (i + 4 > b.length) return bad("JPEG: the file is cut short.");
    const seg = u16(b, i + 2);
    if (seg < 2 || i + 2 + seg > b.length) return bad("JPEG: a segment runs past the end of the file.");
    if (m >= 0xc0 && m <= 0xc2) {
      const nc = b[i + 9];
      if (sof || b[i + 4] !== 8 || (nc !== 1 && nc !== 3) || seg !== 8 + 3 * nc) return bad("JPEG: unsupported format.");
      h = u16(b, i + 5); w = u16(b, i + 7); sof = true;
      const s = sized("image/jpeg", w, h); if (!s.ok) return s;
    }
    if (m === 0xda) {                                                          // SOS, then entropy-coded data
      const ns = b[i + 4];
      if (!sof || ns < 1 || ns > 4 || seg !== 6 + 2 * ns || ++scans > 32) return bad("JPEG: unsupported format.");
      let j = i + 2 + seg;
      for (;;) {
        j = b.indexOf(0xff, j);
        if (j < 0 || j + 1 >= b.length) return bad("JPEG: the file is cut short.");
        const n = b[j + 1];
        if (n === 0x00 || (n >= 0xd0 && n <= 0xd7) || n === 0xff) { j += n === 0xff ? 1 : 2; continue; }
        break;
      }
      i = j; continue;
    }
    i += 2 + seg;
  }
  if (!sof) return bad("JPEG: no image frame.");
  return sized("image/jpeg", w, h);
}

// ---- WebP ---- (RIFF size exact; one still image: VP8, VP8L, or VP8X with optional ALPH + VP8; nothing else)
function webp(b: Uint8Array): LogoResult {
  if (le32(b, 4) !== b.length - 8) return bad("WebP: the file size does not match.");
  const chunks: { t: string; o: number; n: number }[] = [];
  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) return bad("WebP: the file is cut short.");
    const t = ascii(b, i), n = le32(b, i + 4), end = i + 8 + n + (n % 2);
    if (!(WEBP_CHUNKS as readonly string[]).includes(t)) return bad("WebP: animation, metadata and colour profiles are not allowed.");
    if (end > b.length) return bad("WebP: a chunk runs past the end of the file.");
    chunks.push({ t, o: i + 8, n }); i = end;
  }
  const img = (c: { t: string; o: number; n: number } | undefined): [number, number] | null => {
    if (!c) return null;
    const o = c.o;
    if (c.t === "VP8 " && c.n >= 10 && (b[o] & 1) === 0 && at(b, o + 3, [0x9d, 0x01, 0x2a])) return [le16(b, o + 6) & 0x3fff, le16(b, o + 8) & 0x3fff];
    if (c.t === "VP8L" && c.n >= 5 && b[o] === 0x2f && b[o + 4] >> 5 === 0)
      return [1 + (((b[o + 2] & 0x3f) << 8) | b[o + 1]), 1 + (((b[o + 4] & 0x0f) << 10) | (b[o + 3] << 2) | (b[o + 2] >> 6))];
    return null;
  };
  const names = chunks.map((c) => c.t).join(",");
  let dims: [number, number] | null = null;
  if (names === "VP8 " || names === "VP8L") dims = img(chunks[0]);
  else if (names === "VP8X,VP8 " || names === "VP8X,ALPH,VP8 " || names === "VP8X,VP8L") {
    const x = chunks[0];
    if (x.n !== 10 || (b[x.o] & ~0x10) !== 0 || b[x.o + 1] || b[x.o + 2] || b[x.o + 3]) return bad("WebP: animation, metadata and colour profiles are not allowed.");
    const cw = 1 + le24(b, x.o + 4), ch = 1 + le24(b, x.o + 7), inner = img(chunks[chunks.length - 1]);
    if (!inner || inner[0] !== cw || inner[1] !== ch || (names.includes("ALPH") && (b[x.o] & 0x10) === 0)) return bad("WebP: damaged file.");
    dims = inner;
  }
  if (!dims) return bad("WebP: unsupported or damaged file.");
  return sized("image/webp", dims[0], dims[1]);
}

// PostgREST returns bytea as "\x<hex>"; anything else is refused.
export function byteaToBytes(v: unknown): Uint8Array | null {
  if (typeof v !== "string" || !/^\\x([0-9a-f]{2})*$/i.test(v) || v.length > 2 + 2 * LOGO_MAX) return null;
  return Uint8Array.from(Buffer.from(v.slice(2), "hex"));
}
export const bytesToBytea = (b: Uint8Array) => "\\x" + Buffer.from(b).toString("hex");
