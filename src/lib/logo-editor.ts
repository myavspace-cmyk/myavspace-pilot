// Browser-safe logo editing. Inputs are bounded by the editor before processing.
export type LogoPixels = { width: number; height: number; data: Uint8ClampedArray };
export type LogoCrop = { x: number; y: number; width: number; height: number };
export type LogoOptions = {
  crop: LogoCrop;
  trim: boolean;
  removeBackground: boolean;
  background: string;
  tolerance: number;
  tint: string | null;
  size: number;
};
export const FULL_CROP: LogoCrop = { x: 0, y: 0, width: 1, height: 1 };
export const DEFAULT_LOGO_OPTIONS: LogoOptions = {
  crop: FULL_CROP, trim: true, removeBackground: false,
  background: "#ffffff", tolerance: 24, tint: null, size: 90,
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function rgb(hex: string): number[] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Choose a six-digit color.");
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

// Remove matching pixels connected to the image edges. Interior areas of the
// same color remain intact unless connected to an edge.
function removeEdgeBackground(data: Uint8ClampedArray, w: number, h: number, color: string, tolerance: number) {
  const [r, g, b] = rgb(color);
  const limit = clamp(tolerance, 0, 100) ** 2 * 3;
  const seen = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  function visit(i: number) {
    if (seen[i]) return;
    seen[i] = 1;
    const p = i * 4;
    const distance = (data[p] - r) ** 2 + (data[p + 1] - g) ** 2 + (data[p + 2] - b) ** 2;
    if (data[p + 3] !== 0 && distance > limit) return;
    data[p + 3] = 0;
    queue[tail++] = i;
  }
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (head < tail) {
    const i = queue[head++], x = i % w, y = Math.floor(i / w);
    if (x > 0) visit(i - 1);
    if (x + 1 < w) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y + 1 < h) visit(i + w);
  }
}

// Returns a centered, transparent 256px square suitable for the existing
// branding upload. Bilinear sampling uses premultiplied alpha to avoid halos.
export function editLogo(src: LogoPixels, options: LogoOptions): LogoPixels {
  const { width: w, height: h } = src;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 ||
      w > 1024 || h > 1024 || src.data.length !== w * h * 4) throw new Error("Invalid image size.");
  const data = new Uint8ClampedArray(src.data);
  const crop = options.crop;
  let left = clamp(Math.floor(crop.x * w), 0, w - 1);
  let top = clamp(Math.floor(crop.y * h), 0, h - 1);
  let right = clamp(Math.ceil((crop.x + crop.width) * w), left + 1, w);
  let bottom = clamp(Math.ceil((crop.y + crop.height) * h), top + 1, h);
  // Apply removal to the selected region so a manual crop can isolate a logo.
  const cw = right - left, ch = bottom - top;
  const region = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const start = ((top + y) * w + left) * 4;
    region.set(data.subarray(start, start + cw * 4), y * cw * 4);
  }
  if (options.removeBackground) removeEdgeBackground(region, cw, ch, options.background, options.tolerance);
  const tint = options.tint ? rgb(options.tint) : null;
  if (tint) for (let i = 0; i < region.length; i += 4) {
    if (region[i + 3]) { region[i] = tint[0]; region[i + 1] = tint[1]; region[i + 2] = tint[2]; }
  }
  let x0 = 0, y0 = 0, x1 = cw, y1 = ch;
  if (options.trim) {
    let minX = cw, minY = ch, maxX = -1, maxY = -1;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      if (region[(y * cw + x) * 4 + 3] > 8) {
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
    if (maxX >= 0) { x0 = minX; y0 = minY; x1 = maxX + 1; y1 = maxY + 1; }
  }
  const out = new Uint8ClampedArray(256 * 256 * 4);
  const scale = (256 * clamp(options.size, 50, 100) / 100) / Math.max(x1 - x0, y1 - y0);
  const dw = Math.max(1, Math.round((x1 - x0) * scale)), dh = Math.max(1, Math.round((y1 - y0) * scale));
  const ox = Math.floor((256 - dw) / 2), oy = Math.floor((256 - dh) / 2);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const sx = clamp(x0 + (x + 0.5) * (x1 - x0) / dw - 0.5, x0, x1 - 1);
    const sy = clamp(y0 + (y + 0.5) * (y1 - y0) / dh - 0.5, y0, y1 - 1);
    const ax = Math.floor(sx), ay = Math.floor(sy), fx = sx - ax, fy = sy - ay;
    let a = 0, r = 0, g = 0, b = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const px = Math.min(ax + i, x1 - 1), py = Math.min(ay + j, y1 - 1);
      const p = (py * cw + px) * 4, weight = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
      const alpha = region[p + 3] * weight;
      a += alpha; r += region[p] * alpha; g += region[p + 1] * alpha; b += region[p + 2] * alpha;
    }
    const p = ((oy + y) * 256 + ox + x) * 4;
    if (a > 0) { out[p] = r / a; out[p + 1] = g / a; out[p + 2] = b / a; out[p + 3] = a; }
  }
  return { width: 256, height: 256, data: out };
}

// Read dimensions before asking the browser to decode an untrusted image.
// The decoded bitmap is checked again because headers can be inconsistent.
export function sourceImageSize(b: Uint8Array): { width: number; height: number; type: string } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = (offset: number, s: string) => offset + s.length <= b.length &&
    Array.from(s).every((c, i) => b[offset + i] === c.charCodeAt(0));
  if (b.length >= 24 && b[0] === 137 && text(1, "PNG\r\n\x1a\n") && text(12, "IHDR")) {
    return { width: v.getUint32(16), height: v.getUint32(20), type: "image/png" };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i++] !== 0xff) return null;
      while (i < b.length && b[i] === 0xff) i++;
      if (i >= b.length) return null;
      const marker = b[i++];
      if (marker === 0xda || marker === 0xd9) return null;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > b.length) return null;
      const len = v.getUint16(i);
      if (len < 2 || i + len > b.length) return null;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (len < 8) return null;
        return { width: v.getUint16(i + 5), height: v.getUint16(i + 3), type: "image/jpeg" };
      }
      i += len;
    }
  }
  if (b.length >= 20 && text(0, "RIFF") && text(8, "WEBP")) {
    const end = Math.min(b.length, v.getUint32(4, true) + 8);
    const u24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
    for (let i = 12; i + 8 <= end;) {
      const len = v.getUint32(i + 4, true), d = i + 8;
      if (len > end - d) return null;
      if (text(i, "VP8X") && len >= 10) return { width: u24(d + 4) + 1, height: u24(d + 7) + 1, type: "image/webp" };
      if (text(i, "VP8L") && len >= 5 && b[d] === 0x2f) {
        const bits = v.getUint32(d + 1, true);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, type: "image/webp" };
      }
      if (text(i, "VP8 ") && len >= 10 && b[d + 3] === 0x9d && b[d + 4] === 0x01 && b[d + 5] === 0x2a) {
        return { width: v.getUint16(d + 6, true) & 0x3fff, height: v.getUint16(d + 8, true) & 0x3fff, type: "image/webp" };
      }
      i = d + len + (len & 1);
    }
  }
  return null;
}
