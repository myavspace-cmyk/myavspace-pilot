import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyAppearance, themeCookie, THEME_COOKIE_MAX_AGE, appearanceViewport } from "../../src/lib/appearance.ts";

// A small stand-in for the browser document: <html> attributes, the color-scheme tag, and document.cookie writes.
function fakeDoc({ theme = null, https = true, scheme = "light dark" } = {}) {
  const attrs = new Map(theme ? [["data-app-theme", theme]] : []);
  const meta = { content: scheme };
  const cookies = [];
  return {
    cookies, meta,
    documentElement: { setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k), getAttribute: (k) => attrs.get(k) ?? null },
    head: { querySelector: (q) => (q === 'meta[name="color-scheme"]' ? meta : null) },
    location: { protocol: https ? "https:" : "http:" },
    set cookie(v) { cookies.push(v); },
  };
}

for (const [choice, attr, scheme] of [["light", "light", "light"], ["dark", "dark", "dark"], ["system", null, "light dark"]]) {
  test(`${choice}: applies at once and is kept on this device`, () => {
    const doc = fakeDoc({ theme: choice === "light" ? "dark" : "light" });
    assert.equal(applyAppearance(doc, choice), choice);
    assert.equal(doc.documentElement.getAttribute("data-app-theme"), attr, "the page switches immediately");
    assert.equal(doc.meta.content, scheme, "browser color scheme matches");
    assert.deepEqual(doc.cookies, [`theme=${choice}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax; Secure`], "saved on this device");
    // The server renders the same thing from that cookie on the next visit.
    const v = appearanceViewport(choice);
    assert.equal(v.colorScheme, scheme);
  });
}

test("system keeps following the device: no override on the page, both device colors kept", () => {
  const doc = fakeDoc({ theme: "dark" });
  applyAppearance(doc, "system");
  assert.equal(doc.documentElement.getAttribute("data-app-theme"), null);
  const v = appearanceViewport("system");
  assert.deepEqual(v.themeColor.map((c) => c.media ?? "default"), ["(prefers-color-scheme: light)", "(prefers-color-scheme: dark)", "default"]);
  // The styles follow the device when no override is set.
  assert.match(readFileSync("src/app/tokens.css", "utf8"), /@media \(prefers-color-scheme:dark\)\{html:root:not\(\[data-app-theme=light\]\)/);
  // The status bar follows the switch and device changes (it watches data-app-theme and the device setting).
  const bars = readFileSync("src/app/SystemBars.tsx", "utf8");
  assert.match(bars, /attributeFilter: \["data-app-theme"\]/);
  assert.match(bars, /dark\.addEventListener\("change", sync\)/);
});

test("anything unexpected is saved as System; one year, whole site, no account storage", () => {
  assert.equal(themeCookie("purple"), `theme=system; Path=/; Max-Age=31536000; SameSite=Lax`);
  assert.equal(THEME_COOKIE_MAX_AGE, 60 * 60 * 24 * 365);
  assert.equal(applyAppearance(fakeDoc({ https: false }), "<script>"), "system");
});

test("settings: picking saves (no Save theme button); the picker shows the saved choice and confirms it", () => {
  const page = readFileSync("src/app/settings/page.tsx", "utf8");
  assert.doesNotMatch(page, /save-theme|Save theme|setTheme/);
  assert.match(page, /<ThemePicker initial=\{theme\} \/>/);
  assert.match(page, /const theme = appearanceFromCookie\(\(await cookies\(\)\)\.get\("theme"\)\?\.value\);/);
  assert.doesNotMatch(readFileSync("src/app/settings/actions.ts", "utf8"), /setTheme/);
  const p = readFileSync("src/app/settings/ThemePicker.tsx", "utf8");
  assert.match(p, /onChange=\{\(\) => pick\(k\)\}/);
  assert.match(p, /const pick = \(t: Appearance\) => \{ setTheme\(applyAppearance\(document, t\)\); setMsg\(SAVED\[t\]\); \};/);
  for (const k of ["light", "dark", "system"]) assert.match(p, new RegExp(`\\["${k}", "`), k);
  assert.match(p, /aria-live="polite"/);
  assert.match(p, /data-testid=\{`theme-\$\{k\}`\}/, "same test ids as before");
});
