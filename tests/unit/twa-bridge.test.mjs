import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TWA_HELLO, appearanceMessage, bridgeMode, connectAppearanceBridge, parseAppearanceMessage, safeBridgePath } from '../../src/lib/twa-bridge.ts';

const vectors = readFileSync(new URL('../fixtures/twa-appearance-messages.tsv', import.meta.url), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const i = l.lastIndexOf('\t'); return [l.slice(0, i), l.slice(i + 1)]; });

test('shared vectors: the page accepts and rejects exactly what the Android app does', () => {
  assert.ok(vectors.length >= 15);
  for (const [message, expected] of vectors) {
    const r = parseAppearanceMessage(message);
    if (expected === 'REJECT') assert.equal(r, null, message);
    else assert.equal(`${r.mode} ${r.path}`, expected, message);
  }
  assert.equal(parseAppearanceMessage(42), null);
  assert.equal(parseAppearanceMessage('mavs-appearance/1 dark /' + 'a'.repeat(700)), null, 'length limit');
});

test('every message the page builds is one the app accepts', () => {
  for (const choice of ['light', 'dark', null, 'bogus']) {
    for (const path of ['/', '/settings?msg=Theme+saved.', '//evil.example', 'https://evil.example/', '/a b', '/a#x']) {
      const msg = appearanceMessage(bridgeMode(choice), safeBridgePath(path));
      const parsed = parseAppearanceMessage(msg);
      assert.ok(parsed, msg);
      assert.equal(parsed.mode, choice === 'light' || choice === 'dark' ? choice : 'system');
      assert.ok(parsed.path === path || parsed.path === '/', 'unsafe paths become the start page');
    }
  }
});

function fakeWindow(origin = 'https://myavspace-pilot.vercel.app') {
  const listeners = new Set();
  return {
    location: { origin, pathname: '/settings', search: '?msg=Theme+saved.' },
    addEventListener: (t, f) => t === 'message' && listeners.add(f),
    removeEventListener: (t, f) => t === 'message' && listeners.delete(f),
    emit: (event) => listeners.forEach((f) => f(event)),
    count: () => listeners.size,
  };
}
const nextMessage = (port) => new Promise((resolve) => { port.once('message', (e) => resolve(e)); });
const quiet = (port, ms = 30) => new Promise((resolve) => { const t = setTimeout(() => resolve(true), ms); port.once('message', () => { clearTimeout(t); resolve(false); }); });

test('bridge answers only a same-origin hello that carries a port, then reports mode changes once each', async () => {
  const win = fakeWindow();
  let choice = 'dark';
  const bridge = connectAppearanceBridge(win, () => choice);
  const { port1: app, port2: page } = new MessageChannel();
  app.start?.();

  // Ignored: wrong origin, wrong text, no port.
  win.emit({ origin: 'https://evil.example', data: TWA_HELLO, ports: [page] });
  win.emit({ origin: win.location.origin, data: 'hello', ports: [page] });
  win.emit({ origin: win.location.origin, data: TWA_HELLO, ports: [] });
  assert.equal(await quiet(app), true, 'nothing sent before a valid hello');

  win.emit({ origin: win.location.origin, data: TWA_HELLO, ports: [page] });
  assert.equal(await nextMessage(app), 'mavs-appearance/1 dark /settings?msg=Theme+saved.');

  bridge.report();                       // same mode: no message
  assert.equal(await quiet(app), true);
  choice = 'light'; bridge.report();
  assert.equal(await nextMessage(app), 'mavs-appearance/1 light /settings?msg=Theme+saved.');
  choice = null; bridge.report();
  assert.equal(await nextMessage(app), 'mavs-appearance/1 system /settings?msg=Theme+saved.');

  // A new hello (relaunch) re-sends the current mode once.
  const { port1: app2, port2: page2 } = new MessageChannel();
  win.emit({ origin: win.location.origin, data: TWA_HELLO, ports: [page2] });
  assert.equal(await nextMessage(app2), 'mavs-appearance/1 system /settings?msg=Theme+saved.');

  bridge.dispose();
  assert.equal(win.count(), 0, 'listener removed');
  app.close(); page.close(); app2.close(); page2.close();
});

test('outside the Android app the bridge stays silent', async () => {
  const win = fakeWindow();
  const bridge = connectAppearanceBridge(win, () => 'dark');
  bridge.report(); bridge.report();      // no hello, no port: nothing happens and nothing throws
  bridge.dispose();
  const comp = readFileSync(new URL('../../src/app/SystemBars.tsx', import.meta.url), 'utf8');
  assert.match(comp, /const bridge = connectAppearanceBridge\(window, choice\);/);
  assert.match(comp, /switched\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \["data-app-theme"\] \}\);/, 'reports in-app switches');
  assert.match(comp, /bridge\.dispose\(\);/);
  assert.doesNotMatch(comp, /dark\.addEventListener\("change", bridge/, 'phone mode changes are left to Chrome (System scheme)');
});

test('Android prototype: colors, scheme mapping and launch rules match the web app', () => {
  const read = (p) => readFileSync(new URL('../../android/' + p, import.meta.url), 'utf8');
  const policy = read('app/src/main/java/com/myavspace/app/AppearancePolicy.java');
  const ctrl = read('app/src/main/java/com/myavspace/app/TwaController.java');
  const manifest = read('app/src/main/AndroidManifest.xml');
  const lib = readFileSync(new URL('../../src/lib/twa-bridge.ts', import.meta.url), 'utf8');
  assert.match(policy, /LIGHT_BACKGROUND = 0xFFF4F4F6;/);
  assert.match(policy, /DARK_BACKGROUND = 0xFF0A090F;/);
  assert.equal(policy.match(/Pattern\.compile\("(.*)"\)/)[1].replace(/\\\\/g, '\\'), lib.match(/const PATH = \/(.*)\/;/)[1].replace(/\\\//g, '/'), 'same path rule on both sides');
  assert.match(ctrl, /\.setColorScheme\(AppearancePolicy\.colorScheme\(mode\)\)/);
  assert.match(ctrl, /COLOR_SCHEME_LIGHT, bars\(AppearancePolicy\.LIGHT_BACKGROUND\)/);
  assert.match(ctrl, /COLOR_SCHEME_DARK, bars\(AppearancePolicy\.DARK_BACKGROUND\)/);
  assert.match(ctrl, /\.setNavigationBarColor\(background\)/);
  assert.match(ctrl, /RELATION_USE_AS_ORIGIN, origin/, 'messages only over a verified origin');
  assert.match(ctrl, /navigationEvent == NAVIGATION_FINISHED && originVerified/);
  assert.match(ctrl, /if \(!AppearancePolicy\.needsRelaunch\(savedMode\(\), request\.mode\)\) return;/);
  assert.doesNotMatch(ctrl, /--pri|7a12c9|9333ea|8208c9/i, 'brand colors stay on the page header and bottom menu');
  assert.match(manifest, /androidx\.browser\.customtabs\.PostMessageService/);
  assert.doesNotMatch(manifest, /android:scheme="https"|android:autoVerify/, 'no web-link capture: email links keep opening in Chrome');
  assert.doesNotMatch(read('app/build.gradle.kts'), /signingConfig|storePassword/, 'no signing material in the repo');
  for (const k of ['handle_all_urls', 'use_as_origin']) assert.match(read('assetlinks.template.json'), new RegExp(k));
});
