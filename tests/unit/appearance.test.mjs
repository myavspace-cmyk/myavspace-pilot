import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APPEARANCE_BACKGROUNDS, appearanceFromCookie, appearanceLaunchColor, appearanceViewport } from '../../src/lib/appearance.ts';

test('explicit appearance controls browser chrome', () => {
  for (const theme of ['light', 'dark']) {
    assert.equal(appearanceFromCookie(theme), theme);
    assert.deepEqual(appearanceViewport(theme), { colorScheme: theme, themeColor: APPEARANCE_BACKGROUNDS[theme] });
  }
});

test('system appearance follows the device color preference', () => {
  for (const value of [undefined, 'system', 'invalid']) {
    assert.equal(appearanceFromCookie(value), 'system');
    assert.deepEqual(appearanceViewport(value).themeColor, [
      { media: '(prefers-color-scheme: light)', color: APPEARANCE_BACKGROUNDS.light },
      { media: '(prefers-color-scheme: dark)', color: APPEARANCE_BACKGROUNDS.dark },
      { color: APPEARANCE_BACKGROUNDS.light },
    ]);
  }
});

test('browser chrome follows appearance, launch is white and app bars retain brand colors', () => {
  const demo = readFileSync(new URL('../../src/app/demo.css', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../../src/app/account-header.css', import.meta.url), 'utf8');
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.light}`));
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.dark}`));
  assert.equal(appearanceLaunchColor('light'), '#FFFFFF');
  assert.equal(appearanceLaunchColor('dark'), '#FFFFFF');
  assert.equal(appearanceLaunchColor('system'), '#FFFFFF');
  assert.match(header, /\.app \.top\.account-header\s*\{[^}]*background: var\(--pri\);\s*color: var\(--onpri\)/);
  assert.match(demo, /\.tm-bar\{[^}]*background:var\(--pri\);color:var\(--onpri\)/);
  assert.doesNotMatch(header, /\.app\[data-brand=(platform|company)\]/);
});

test('installed app splash is white while system bars follow appearance', async () => {
  const { appearanceManifestColors } = await import('../../src/lib/appearance.ts');
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  assert.deepEqual(appearanceManifestColors('light'), { theme_color: light, background_color: '#FFFFFF' });
  assert.deepEqual(appearanceManifestColors('dark'), { theme_color: dark, background_color: '#FFFFFF' });
  for (const v of [undefined, 'system', 'bogus']) {
    assert.deepEqual(appearanceManifestColors(v), { theme_color: light, background_color: '#FFFFFF', color_scheme_dark: { theme_color: dark, background_color: '#FFFFFF' } });
  }
  const route = readFileSync(new URL('../../src/app/manifest.webmanifest/route.ts', import.meta.url), 'utf8');
  assert.match(route, /const colors = appearanceManifestColors\(\(await cookies\(\)\)\.get\("theme"\)\?\.value\);/);
  assert.match(route, /\.\.\.info, id: "\/", start_url: "\/launch", scope: "\/", display: "standalone",\s*\.\.\.colors,/);
  assert.doesNotMatch(route, /#8208c9[\s\S]*theme_color: launch/, 'the brand purple is never the installed app system-bar color');
});

test('theme-color tags follow the saved choice, or each tag its media query in System mode', async () => {
  const { themeColorForTag } = await import('../../src/lib/appearance.ts');
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  const L = '(prefers-color-scheme: light)', D = '(prefers-color-scheme: dark)';
  for (const media of [L, D, null]) for (const phoneDark of [false, true]) {
    assert.equal(themeColorForTag('light', media, phoneDark), light, 'Light wins over the phone');
    assert.equal(themeColorForTag('dark', media, phoneDark), dark, 'Dark wins over the phone');
  }
  for (const phoneDark of [false, true]) {
    assert.equal(themeColorForTag(null, L, phoneDark), light, 'System keeps a light-query tag light');
    assert.equal(themeColorForTag(null, D, phoneDark), dark, 'System keeps a dark-query tag dark');
    assert.equal(themeColorForTag(undefined, '(prefers-color-scheme:dark)', phoneDark), dark);
  }
  // An untagged tag left over from a Light or Dark page follows the phone in System mode (found in the Chrome test).
  assert.equal(themeColorForTag(null, null, false), light);
  assert.equal(themeColorForTag(null, null, true), dark);
});

test('system bars are synced live without touching the brand header or bottom menu', () => {
  const comp = readFileSync(new URL('../../src/app/SystemBars.tsx', import.meta.url), 'utf8');
  const layout = readFileSync(new URL('../../src/app/layout.tsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../../src/lib/appearance.ts', import.meta.url), 'utf8');
  assert.match(comp, /^"use client";/);
  assert.match(comp, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
  assert.match(comp, /attributeFilter: \["data-app-theme"\]/);
  assert.match(comp, /removeEventListener\("change", sync\); seen\.disconnect\(\);/, 'listeners cleaned up');
  assert.match(layout, /<body><InstallListener \/><SystemBars \/>/);
  assert.match(layout, /appleWebApp: \{ capable: true, statusBarStyle: "default" as const \}/, 'solid iPhone status bar, never black-translucent');
  assert.doesNotMatch(layout + comp, /viewportFit|viewport-fit|black-translucent/, 'no content behind the status bar: safe areas unchanged');
  const sync = lib.slice(lib.indexOf('export function syncThemeColorTags'), lib.indexOf('export function appearanceViewport'));
  assert.doesNotMatch(sync, /--pri|--onpri|account-header|tm-bar|style\./, 'sync only changes theme-color tags');
});

test('draft Android wrapper keeps system bars on the appearance colors, not the brand purple', () => {
  const twa = JSON.parse(readFileSync(new URL('../../native/android-twa/twa-manifest.json', import.meta.url), 'utf8'));
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  for (const k of ['themeColor', 'navigationColor', 'navigationDividerColor']) assert.equal(twa[k], light, k);
  assert.equal(twa.backgroundColor, '#FFFFFF', 'pure white launch background');
  for (const k of ['themeColorDark', 'navigationColorDark', 'navigationDividerColorDark']) assert.equal(twa[k], dark, k);
  assert.match(twa._comment, /DRAFT/);
});

test('manifest is requested with cookies so the installed app gets the saved appearance', () => {
  const layout = readFileSync(new URL('../../src/app/layout.tsx', import.meta.url), 'utf8');
  // Browsers omit cookies on manifest requests unless the link asks for them (verified in headless Chrome).
  assert.match(layout, /<link rel="manifest" href="\/manifest\.webmanifest" crossOrigin="use-credentials" \/>/);
  assert.equal((layout.match(/rel="manifest"/g) || []).length, 1, 'one manifest link');
  assert.doesNotMatch(layout.slice(layout.indexOf('export const metadata'), layout.indexOf('export async function generateViewport')), /manifest:/, 'no second link from metadata');
  const sw = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /event\.respondWith\(fetch\(event\.request\)\)/, 'service worker passes the request (and its credentials mode) through');
});
