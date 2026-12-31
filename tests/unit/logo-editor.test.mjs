import { test } from "node:test";
import assert from "node:assert/strict";
import { editLogo, sourceImageSize, DEFAULT_LOGO_OPTIONS, FULL_CROP } from "../../src/lib/logo-editor.ts";

function image(width, height, color) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(color, i);
  return { width, height, data };
}
function pixel(p, x, y, color) { p.data.set(color, (y * p.width + x) * 4); }
function bounds(p) {
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    if (p.data[(y * p.width + x) * 4 + 3] > 8) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1 };
}
const opts = patch => ({ ...DEFAULT_LOGO_OPTIONS, crop: { ...FULL_CROP }, ...patch });
test("trims transparent margins, preserves aspect ratio and centers on a transparent square", () => {
  const src = image(10, 10, [0, 0, 0, 0]);
  for (let y = 4; y < 6; y++) for (let x = 2; x < 8; x++) pixel(src, x, y, [20, 80, 160, 255]);
  const original = src.data.slice(), out = editLogo(src, opts({}));
  assert.deepEqual([out.width, out.height], [256, 256]);
  const b = bounds(out);
  assert.ok(Math.abs((b.x0 + b.x1) - 255) <= 1);
  assert.ok(Math.abs((b.y0 + b.y1) - 255) <= 1);
  assert.ok(Math.abs((b.x1 - b.x0 + 1) / (b.y1 - b.y0 + 1) - 3) < 0.05);
  assert.deepEqual(src.data, original);
});
test("removes connected background while preserving enclosed areas", () => {
  const src = image(5, 5, [255, 255, 255, 255]);
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) {
    if (x === 1 || x === 3 || y === 1 || y === 3) pixel(src, x, y, [0, 0, 0, 255]);
  }
  const out = editLogo(src, opts({ removeBackground: true, background: "#ffffff", size: 100 }));
  assert.equal(out.data[3], 255); // trim removed the outer transparent border
  const middle = (128 * 256 + 128) * 4;
  assert.ok(out.data[middle] >= 250 && out.data[middle + 1] >= 250 && out.data[middle + 2] >= 250);
  assert.equal(out.data[middle + 3], 255);
});
test("recolors without changing alpha and supports a selected crop", () => {
  const src = image(4, 2, [0, 0, 0, 0]);
  pixel(src, 2, 0, [100, 40, 20, 128]);
  const out = editLogo(src, opts({ crop: { x: 0.5, y: 0, width: 0.5, height: 1 }, tint: "#123456" }));
  const i = (128 * 256 + 128) * 4;
  assert.deepEqual(Array.from(out.data.slice(i, i + 4)), [18, 52, 86, 128]);
});
test("rejects oversized input and invalid colors", () => {
  assert.throws(() => editLogo(image(1025, 1, [0, 0, 0, 0]), opts({})), /Invalid image size/);
  assert.throws(() => editLogo(image(1, 1, [0, 0, 0, 255]), opts({ tint: "red" })), /color/);
});
test("reads PNG, JPEG and WebP dimensions before decoding", () => {
  const png = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,1,0,0,0,0,128]);
  assert.deepEqual(sourceImageSize(png), { width: 256, height: 128, type: "image/png" });
  const jpeg = Uint8Array.from([255,216,255,192,0,8,8,0,128,1,0,0]);
  assert.deepEqual(sourceImageSize(jpeg), { width: 256, height: 128, type: "image/jpeg" });
  const webp = new Uint8Array(30);
  webp.set([82,73,70,70,22,0,0,0,87,69,66,80,86,80,56,88,10,0,0,0]);
  webp.set([255,0,0,127,0,0], 24);
  assert.deepEqual(sourceImageSize(webp), { width: 256, height: 128, type: "image/webp" });
  assert.equal(sourceImageSize(new Uint8Array([1, 2, 3])), null);
  assert.equal(sourceImageSize(jpeg.slice(0, 7)), null);
});
