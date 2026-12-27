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

test('browser chrome and launch colors follow appearance while app bars retain brand colors', () => {
  const demo = readFileSync(new URL('../../src/app/demo.css', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../../src/app/account-header.css', import.meta.url), 'utf8');
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.light}`));
  assert.ok(demo.includes(`--ld0:${APPEARANCE_BACKGROUNDS.dark}`));
  assert.equal(appearanceLaunchColor('light'), APPEARANCE_BACKGROUNDS.light);
  assert.equal(appearanceLaunchColor('dark'), APPEARANCE_BACKGROUNDS.dark);
  assert.equal(appearanceLaunchColor('system'), APPEARANCE_BACKGROUNDS.light);
  assert.match(header, /\.app \.top\.account-header\s*\{[^}]*background: var\(--pri\);\s*color: var\(--onpri\)/);
  assert.match(demo, /\.tm-bar\{[^}]*background:var\(--pri\);color:var\(--onpri\)/);
  assert.doesNotMatch(header, /\.app\[data-brand=(platform|company)\]/);
});
