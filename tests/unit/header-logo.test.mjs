// Platform header logo: transparent background (a solid one is removed with soft edges), standard 275 x 150 frame,
// aspect ratio kept, centered; uploads that would show a box or be hard to see are refused. Sidebar logos untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodePng, encodePng } from "../../src/lib/logo-check.ts";
import { HEADER_LOGO_SIZE } from "../../src/lib/platform-logo-assets.ts";
import { HEADER_LOGO_STORED, checkHeaderLogoUpload, colorToAlpha, headerContrast, normalizeHeaderLogo,
  solidBackground, transparentBorderShare, visibleBox } from "../../src/lib/header-logo.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const PURPLE = [0x82, 0x08, 0xc9], WHITE = [255, 255, 255];

/** w x h image: background `bg` (alpha bgA), with an anti-aliased `ink` ellipse+bar "logo" in a given box. */
function image(w, h, { bg = PURPLE, bgA = 255, ink = WHITE, box = [0.2, 0.25, 0.8, 0.75] } = {}) {
  const rgba = new Uint8Array(w * h * 4);
  const [bx0, by0, bx1, by1] = [box[0] * w, box[1] * h, box[2] * w, box[3] * h];
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, rx = (bx1 - bx0) / 2, ry = (by1 - by0) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cov = 0;                                         // 4x4 supersampled coverage -> soft edges
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
      if (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1) cov++;
    }
    cov /= 16;
    const o = (y * w + x) * 4, a = cov + (bgA / 255) * (1 - cov);
    for (let c = 0; c < 3; c++) rgba[o + c] = a ? Math.round((ink[c] * cov + bg[c] * (bgA / 255) * (1 - cov)) / a) : 0;
    rgba[o + 3] = Math.round(a * 255);
  }
  return { width: w, height: h, rgba };
}
const px = (p, x, y) => Array.from(p.rgba.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4));

test("the stored header frame is 275 x 150 at the 256 px storage limit (256 x 140, same shape)", () => {
  assert.deepEqual(HEADER_LOGO_SIZE, { width: 275, height: 150 });
  assert.deepEqual(HEADER_LOGO_STORED, { width: 256, height: 140 });
  assert.ok(Math.abs(256 / 140 - 275 / 150) < 0.01);
});

for (const [name, bg] of [["purple", PURPLE], ["white", WHITE], ["black", [0, 0, 0]]]) {
  test(`a solid ${name} background behind the logo is removed: transparent all round, no box left`, () => {
    const src = image(275, 150, { bg, ink: name === "white" ? [240, 240, 255] : WHITE });
    assert.deepEqual(solidBackground(src), bg);
    const out = normalizeHeaderLogo(src);
    assert.equal(out.width, 256); assert.equal(out.height, 140);
    assert.equal(transparentBorderShare(out), 1);
    for (const [x, y] of [[0, 0], [255, 0], [0, 139], [255, 139], [0, 70], [255, 70], [128, 0], [128, 139]]) assert.equal(px(out, x, y)[3], 0, `${x},${y}`);
  });
}

test("removing a purple background leaves no purple fringe on the white logo's soft edges", () => {
  const out = colorToAlpha(image(275, 150), PURPLE);
  let edges = 0;
  for (let o = 0; o < out.rgba.length; o += 4) {
    const a = out.rgba[o + 3];
    if (a > 20 && a < 235) { edges++; for (let c = 0; c < 3; c++) assert.ok(out.rgba[o + c] >= 245, `edge color ${out.rgba.subarray(o, o + 4)}`); }
  }
  assert.ok(edges > 50, "the test logo has soft edges");
});

test("an already transparent logo keeps its pixels' colors and is not keyed", () => {
  const src = image(275, 150, { bgA: 0 });
  assert.equal(solidBackground(src), null);
  const out = normalizeHeaderLogo(src);
  assert.equal(transparentBorderShare(out), 1);
  const c = px(out, 128, 70); assert.deepEqual(c, [255, 255, 255, 255]);
});

for (const [name, w, h, box] of [["wide", 600, 120, [0.05, 0.1, 0.95, 0.9]], ["tall", 120, 400, [0.1, 0.05, 0.9, 0.95]],
  ["small", 40, 30, [0.1, 0.1, 0.9, 0.9]], ["off-centre", 275, 150, [0.02, 0.05, 0.4, 0.5]]]) {
  test(`${name} upload: trimmed, centered on the frame, aspect ratio kept, fits inside`, () => {
    const src = image(w, h, { bgA: 0, box });
    const a = visibleBox(src), out = normalizeHeaderLogo(src), b = visibleBox(out);
    assert.equal(out.width, 256); assert.equal(out.height, 140);
    assert.ok(b.x >= 1 && b.y >= 1 && b.x + b.w <= 255 && b.y + b.h <= 139, JSON.stringify(b));
    assert.ok(Math.abs(b.w / b.h - a.w / a.h) / (a.w / a.h) < 0.06, `aspect ${a.w / a.h} -> ${b.w / b.h}`);
    assert.ok(Math.abs(b.x + b.w / 2 - 128) <= 1.5 && Math.abs(b.y + b.h / 2 - 70) <= 1.5, `centered ${JSON.stringify(b)}`);
    assert.ok(b.w >= 250 || b.h >= 134, "fills the frame in its limiting direction");
  });
}

test("the bundled white MyAVSpace logo passes the upload check and stays transparent", () => {
  const d = decodePng(new Uint8Array(readFileSync(new URL("../../public/brand/logo-watermark-white.png", import.meta.url))));
  assert.ok(d.ok);
  const r = checkHeaderLogoUpload(d);
  assert.ok(r.ok, r.error);
  assert.equal(r.pixels.width, 256); assert.equal(r.pixels.height, 140);
  assert.equal(transparentBorderShare(r.pixels), 1);
  assert.ok(headerContrast(r.pixels) >= 4.5, "white on the purple header");
  const png = encodePng(r.pixels);
  assert.equal(png[25], 6, "served as RGBA (color type 6), so transparency reaches the browser");
});

test("upload check: white logo on a solid purple box is accepted and its box removed", () => {
  const r = checkHeaderLogoUpload(image(275, 150));
  assert.ok(r.ok); assert.equal(transparentBorderShare(r.pixels), 1);
});

test("upload check: a background that isn't solid or transparent (photo, gradient) is refused", () => {
  const g = image(275, 150, { bgA: 0 });
  for (let y = 0; y < 150; y++) for (let x = 0; x < 275; x++) {
    const o = (y * 275 + x) * 4; if (g.rgba[o + 3] < 255) { g.rgba[o] = x % 256; g.rgba[o + 1] = (y * 3) % 256; g.rgba[o + 2] = 90; g.rgba[o + 3] = 255; }
  }
  const r = checkHeaderLogoUpload(g);
  assert.equal(r.ok, false); assert.match(r.error, /transparent background/); assert.match(r.error, /275 × 150/);
});

test("upload check: a dark logo that would disappear on the purple header is refused", () => {
  const r = checkHeaderLogoUpload(image(275, 150, { bgA: 0, ink: [60, 0, 90] }));
  assert.equal(r.ok, false); assert.match(r.error, /too dark/);
});

test("upload check: an empty (fully transparent) image is refused", () => {
  const r = checkHeaderLogoUpload({ width: 275, height: 150, rgba: new Uint8Array(275 * 150 * 4) });
  assert.equal(r.ok, false); assert.match(r.error, /empty/);
});

// ---- wiring ----------------------------------------------------------------------------------------------------
test("uploads: only the header kind goes through the header check; sidebar and app icon are stored as before", () => {
  const a = read("src/app/admin/customization/actions.ts");
  assert.match(a, /else if \(kind === "header"\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*const h = checkHeaderLogoUpload\(p\);/);
  assert.match(a, /\} else pixels = \{ width: p\.width, height: p\.height, rgba: bytesToBytea\(p\.rgba\) \};/);
});

test("serving: header logos (including ones saved earlier) are normalized; sidebar light and dark are served as saved", () => {
  const r = read("src/app/api/platform-logo/route.ts");
  assert.match(r, /const out = kind === "header" \? normalizeHeaderLogo\(pixels\) : pixels;/);
  assert.match(r, /encodePng\(out\)/);
});

test("light and dark sidebar logos stay separate assets with their own previews", () => {
  const kinds = read("src/lib/platform-logo-assets.ts"), editor = read("src/app/admin/customization/PlatformLogoEditor.tsx");
  const shell = read("src/app/Shell.tsx"), css = read("src/app/platform-logo.css");
  assert.match(kinds, /"app_icon", "header", "sidebar", "sidebar_dark"/);
  assert.match(shell, /platformLogoUrl=\{navLogoUrl\("sidebar"\)\}/);
  assert.match(shell, /platformLogoDarkUrl=\{navLogoUrl\("sidebar_dark"\)\}/);
  assert.match(editor, /kind === "sidebar_dark" && \(localUrl \|\| \(hasLogo && !failed\)\) \? "var\(--side\)"/);
  assert.match(css, /\[data-app-theme=dark\] \.platform-logo-dark/);
});

test("admin preview shows the header logo on the purple header color, with the 275 x 150 guidance", () => {
  const e = read("src/app/admin/customization/PlatformLogoEditor.tsx");
  assert.match(e, /kind === "header" \? "var\(--brand\)" : "white"/);
  assert.match(e, /white logo on a transparent background/);
});

test("header CSS: no box behind the platform logo, aspect ratio kept, height bounded by the header", () => {
  const c = read("src/app/account-header.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = /\.account-header-logo \.custom-platform-header \{([^}]*)\}/.exec(c)[1];
  assert.match(rule, /background: transparent/); assert.match(rule, /padding: 0/);
  assert.match(rule, /aspect-ratio: 275 \/ 150/); assert.match(rule, /width: auto; height: auto; max-width: 100%; max-height: 100%/);
  assert.doesNotMatch(rule, /accent-on|#fff|white|border-radius: [1-9]/);
  assert.match(c, /\.account-header-logo img \{[^}]*object-fit: contain/);
  assert.match(c, /\.account-header-logo:has\(\.custom-platform-header\) \{ width: min\(clamp\(72px, 24vw, 220px\), calc\(var\(--header-logo-size, 52px\) \* 275 \/ 150\)\); \}/);
  assert.match(c, /\.account-header-logo \{\s*height: var\(--header-logo-size, 52px\);\s*width: clamp\(72px, 24vw, 220px\);/);
  // The logo area is never taller than the header allows.
  assert.match(read("src/app/Shell.tsx"), /"--header-logo-size": `\$\{Math\.min\(ui\.headerLogoSize, ui\.headerHeight - 8\)\}px`/);
});
