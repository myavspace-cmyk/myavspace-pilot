import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APPEARANCE_BACKGROUNDS, appearanceFromCookie, appearanceViewport } from '../../src/lib/appearance.ts';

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

test('browser chrome matches app surfaces and both brands follow appearance', () => {
  const demo = readFileSync(new URL('../../src/app/demo.css', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../../src/app/account-header.css', import.meta.url), 'utf8');
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.light}`));
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.dark}`));
  assert.match(header, /\.app\[data-brand=platform\] \.top\.account-header,\s*\.app\[data-brand=platform\] \.tmenu \.tm-bar\s*\{\s*background: var\(--bg\);\s*color: var\(--ink\)/);
  assert.match(header, /\.app\[data-brand=company\] \.top\.account-header,\s*\.app\[data-brand=company\] \.tmenu \.tm-bar\s*\{\s*background: var\(--bg\);\s*background: color-mix\(in srgb, var\(--bg\) 92%, var\(--pri\)\);\s*color: var\(--ink\)/);
  assert.match(header, /\.app\[data-brand=company\] \.account-header-logo img\s*\{\s*background: var\(--pri\)/);
});
