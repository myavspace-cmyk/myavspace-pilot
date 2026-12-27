// Platform header logo: a white MyAVSpace logo shown straight on the purple header, with no box behind it.
// Server only (works on decoded 8-bit RGBA pixels from src/lib/logo-check.ts).
//
// Every header logo goes through normalizeHeaderLogo, both when it is uploaded and when it is served:
//  1. A solid background color (for example a white or purple rectangle behind the logo) is turned transparent,
//     keeping soft edges ("color to alpha", so no colored fringe is left).
//  2. The logo is trimmed to its visible pixels and centered, aspect ratio kept, on the standard 275 x 150 frame.
//     Stored logos are capped at 256 px a side (database rule), so the frame is stored at 256 x 140, same shape.
// Uploads are also checked (checkHeaderLogoUpload): the background must end up transparent, and the logo must be
// light enough to read on the purple header.
import type { Pixels } from "@/lib/logo-check";
import { HEADER_LOGO_SIZE } from "@/lib/platform-logo-assets";

/** Stored frame: 275 x 150 scaled to the 256 px storage limit. */
export const HEADER_LOGO_STORED = { width: 256, height: Math.round(256 * HEADER_LOGO_SIZE.height / HEADER_LOGO_SIZE.width) } as const;
/** The platform header's fill (tokens.css --brand). The header logo is checked for contrast against it. */
export const HEADER_FILL = [0x82, 0x08, 0xc9] as const;
const MARGIN = 2;                 // px of clear space kept around the trimmed logo inside the stored frame

const border = (p: Pixels) => {
  const out: number[] = [];
  for (let x = 0; x < p.width; x++) out.push(x, (p.height - 1) * p.width + x);
  for (let y = 1; y < p.height - 1; y++) out.push(y * p.width, y * p.width + p.width - 1);
  return out;
};

/** The background color, if the image sits on one solid opaque color (most of its border is that color). */
export function solidBackground(p: Pixels): [number, number, number] | null {
  const idx = border(p), px = p.rgba;
  const opaque = idx.filter((i) => px[i * 4 + 3] >= 250);
  if (opaque.length < idx.length * 0.9) return null;
  const med = [0, 1, 2].map((c) => { const v = opaque.map((i) => px[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; }) as [number, number, number];
  const near = opaque.filter((i) => Math.max(...[0, 1, 2].map((c) => Math.abs(px[i * 4 + c] - med[c]))) <= 24);
  return near.length >= idx.length * 0.9 ? med : null;
}

/** Make `bg` transparent: each pixel becomes the least-transparent color that, over bg, gives the same result. */
export function colorToAlpha(p: Pixels, bg: readonly [number, number, number]): Pixels {
  const src = p.rgba, out = new Uint8Array(src.length);
  for (let o = 0; o < src.length; o += 4) {
    let a = 0;
    for (let c = 0; c < 3; c++) {
      const v = src[o + c], b = bg[c];
      const ac = v > b ? (v - b) / (255 - b || 1) : v < b ? (b - v) / (b || 1) : 0;
      if (ac > a) a = ac;
    }
    if (a < 4 / 255) { out[o + 3] = 0; continue; }        // background (and near-background noise) goes fully clear
    for (let c = 0; c < 3; c++) out[o + c] = Math.max(0, Math.min(255, Math.round(bg[c] + (src[o + c] - bg[c]) / a)));
    out[o + 3] = Math.round(a * src[o + 3]);
  }
  return { width: p.width, height: p.height, rgba: out };
}

/** Share of border pixels that are (almost) fully transparent. */
export function transparentBorderShare(p: Pixels): number {
  const idx = border(p);
  return idx.filter((i) => p.rgba[i * 4 + 3] < 32).length / idx.length;
}

/** Bounding box of visible pixels, or null when the image is fully transparent. */
export function visibleBox(p: Pixels, min = 8): { x: number; y: number; w: number; h: number } | null {
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.rgba[(y * p.width + x) * 4 + 3] > min) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Premultiplied-alpha resample of a crop: area average when shrinking, bilinear when enlarging.
function resample(p: Pixels, box: { x: number; y: number; w: number; h: number }, tw: number, th: number): Uint8Array {
  const out = new Uint8Array(tw * th * 4), sx = box.w / tw, sy = box.h / th;
  const at = (x: number, y: number, c: number) => {
    const o = ((box.y + y) * p.width + box.x + x) * 4;
    return c === 3 ? p.rgba[o + 3] : p.rgba[o + c] * p.rgba[o + 3];
  };
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    const acc = [0, 0, 0, 0]; let wsum = 0;
    if (sx >= 1 && sy >= 1) {
      const xa = tx * sx, xb = xa + sx, ya = ty * sy, yb = ya + sy;
      for (let y = Math.floor(ya); y < Math.min(box.h, Math.ceil(yb)); y++) {
        const fy = Math.min(yb, y + 1) - Math.max(ya, y);
        for (let x = Math.floor(xa); x < Math.min(box.w, Math.ceil(xb)); x++) {
          const f = fy * (Math.min(xb, x + 1) - Math.max(xa, x));
          for (let c = 0; c < 4; c++) acc[c] += at(x, y, c) * f;
          wsum += f;
        }
      }
    } else {
      const fx = Math.max(0, Math.min(box.w - 1, (tx + 0.5) * sx - 0.5)), fy = Math.max(0, Math.min(box.h - 1, (ty + 0.5) * sy - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(box.w - 1, x0 + 1), y1 = Math.min(box.h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      for (const [x, y, f] of [[x0, y0, (1 - ax) * (1 - ay)], [x1, y0, ax * (1 - ay)], [x0, y1, (1 - ax) * ay], [x1, y1, ax * ay]] as const)
        { for (let c = 0; c < 4; c++) acc[c] += at(x, y, c) * f; wsum += f; }
    }
    const o = (ty * tw + tx) * 4, a = acc[3] / wsum;
    out[o + 3] = Math.round(a);
    if (acc[3] > 0) for (let c = 0; c < 3; c++) out[o + c] = Math.round(acc[c] / acc[3]);
  }
  return out;
}

/** Background removed (when solid), trimmed, centered on the stored 275 x 150 frame (256 x 140), aspect kept. */
export function normalizeHeaderLogo(p: Pixels): Pixels {
  const bg = solidBackground(p);
  const clear = bg ? colorToAlpha(p, bg) : p;
  const { width: W, height: H } = HEADER_LOGO_STORED;
  const rgba = new Uint8Array(W * H * 4);
  const box = visibleBox(clear);
  if (!box) return { width: W, height: H, rgba };
  const s = Math.min((W - 2 * MARGIN) / box.w, (H - 2 * MARGIN) / box.h);
  const tw = Math.max(1, Math.round(box.w * s)), th = Math.max(1, Math.round(box.h * s));
  const img = resample(clear, box, tw, th), ox = Math.floor((W - tw) / 2), oy = Math.floor((H - th) / 2);
  for (let y = 0; y < th; y++) rgba.set(img.subarray(y * tw * 4, (y + 1) * tw * 4), ((oy + y) * W + ox) * 4);
  return { width: W, height: H, rgba };
}

const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** WCAG contrast of the logo's visible pixels (alpha-weighted average color) against the purple header. */
export function headerContrast(p: Pixels): number {
  let r = 0, g = 0, b = 0, a = 0;
  for (let o = 0; o < p.rgba.length; o += 4) { const w = p.rgba[o + 3]; if (w > 128) { r += p.rgba[o] * w; g += p.rgba[o + 1] * w; b += p.rgba[o + 2] * w; a += w; } }
  if (!a) return 1;
  const L1 = lum(r / a, g / a, b / a), L2 = lum(...HEADER_FILL), [hi, lo] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Upload check for the header logo: a message for the admin, or the normalized pixels to store. */
export function checkHeaderLogoUpload(p: Pixels): { ok: true; pixels: Pixels } | { ok: false; error: string } {
  const bg = solidBackground(p);
  const clear = bg ? colorToAlpha(p, bg) : p;
  if (!visibleBox(clear)) return { ok: false, error: "The header logo is empty. Upload the white MyAVSpace logo as a PNG." };
  if (transparentBorderShare(clear) < 0.5)
    return { ok: false, error: `The header logo needs a transparent background. Upload a ${HEADER_LOGO_SIZE.width} × ${HEADER_LOGO_SIZE.height} PNG with a transparent background.` };
  if (headerContrast(clear) < 3)
    return { ok: false, error: "The header logo is too dark to see on the purple header. Upload the white version of the logo." };
  return { ok: true, pixels: normalizeHeaderLogo(p) };
}
