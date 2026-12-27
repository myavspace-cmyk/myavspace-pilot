import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import {
  APPLY_WINDOW_MS, EARLY_CAPTURE_SCRIPT, TWA_HELLO, appearanceIntentUrl, appearanceMessage, bridgeMode,
  connectAppearanceBridge, parseAppearanceMessage, parsePendingMessage, relaunchPath,
} from '../../src/lib/twa-bridge.ts';

const ORIGIN = 'https://myavspace-pilot.vercel.app';
const vectors = readFileSync(new URL('../fixtures/twa-appearance-messages.tsv', import.meta.url), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const i = l.lastIndexOf('\t'); return [l.slice(0, i), l.slice(i + 1)]; });

test('shared vectors: the page accepts and rejects exactly what the Android app does', () => {
  assert.ok(vectors.length >= 25);
  for (const [message, expected] of vectors) {
    const r = parseAppearanceMessage(message);
    if (expected === 'REJECT') assert.equal(r, null, message);
    else assert.equal(`${r.mode} ${r.path}`, expected, message);
  }
  assert.equal(parseAppearanceMessage(42), null);
  assert.equal(parseAppearanceMessage('mavs-appearance/1 dark /' + 'a'.repeat(700)), null, 'length limit');
});

test('relaunch paths: never a query, never a sign-in or one-time-link page', () => {
  assert.equal(relaunchPath('/settings'), '/settings');
  assert.equal(relaunchPath('/settings?msg=Theme+saved.'), '/', 'a query is never forwarded');
  for (const p of ['/auth/callback', '/auth', '/login', '/signup', '/forgot-password', '/reset-password', '/mavs-admin/accept', '/unsubscribe', '/api/x']) {
    assert.equal(relaunchPath(p), '/', p);
  }
  assert.equal(relaunchPath('/authors'), '/authors', 'only whole path segments match');
  for (const choice of ['light', 'dark', null, 'bogus']) {
    for (const path of ['/', '/settings', '//evil.example', 'https://evil.example/', '/a b', '/a#x', '/reset-password']) {
      const parsed = parseAppearanceMessage(appearanceMessage(bridgeMode(choice), path));
      assert.ok(parsed, 'every message the page builds is one the app accepts');
      assert.ok(parsed.path === path || parsed.path === '/');
    }
  }
  const link = appearanceIntentUrl('dark', '/reset-password');
  assert.equal(link, 'intent://appearance?mode=dark&path=%2F#Intent;scheme=myavspace-app;package=com.myavspace.app;end');
});

function fakeWindow({ activation = true } = {}) {
  const listeners = new Set();
  const win = {
    location: { origin: ORIGIN, pathname: '/settings', search: '?msg=Theme+saved.', assigned: [], assign(u) { this.assigned.push(u); } },
    navigator: { userActivation: { isActive: activation } },
    addEventListener: (t, f) => t === 'message' && listeners.add(f),
    removeEventListener: (t, f) => t === 'message' && listeners.delete(f),
    emit: (event) => listeners.forEach((f) => f(event)),
    count: () => listeners.size,
  };
  return win;
}
function fakeDocument() {
  const listeners = new Set();
  return { addEventListener: (t, f) => t === 'submit' && listeners.add(f), removeEventListener: (t, f) => listeners.delete(f), submit: (id) => listeners.forEach((f) => f({ target: { id } })) };
}
const next = (port) => new Promise((resolve) => port.once('message', resolve));
const quiet = (port, ms = 30) => new Promise((resolve) => { const t = setTimeout(() => resolve(true), ms); port.once('message', () => { clearTimeout(t); resolve(false); }); });

test('bridge answers only a same-origin hello with a port; sends the path without its query; once per change', async () => {
  const win = fakeWindow(), doc = fakeDocument();
  let choice = 'dark';
  const bridge = connectAppearanceBridge(win, doc, () => choice);
  const { port1: app, port2: page } = new MessageChannel();
  win.emit({ origin: 'https://evil.example', data: TWA_HELLO, ports: [page] });
  win.emit({ origin: ORIGIN, data: 'hello', ports: [page] });
  win.emit({ origin: ORIGIN, data: TWA_HELLO, ports: [] });
  assert.equal(await quiet(app), true, 'nothing sent before a valid hello');
  win.emit({ origin: ORIGIN, data: TWA_HELLO, ports: [page] });
  assert.equal(await next(app), 'mavs-appearance/1 dark /settings', 'query dropped');
  bridge.report();
  assert.equal(await quiet(app), true, 'same mode: nothing');
  choice = 'light'; bridge.report();
  assert.equal(await next(app), 'mavs-appearance/1 light /settings');
  assert.deepEqual(win.location.assigned, [], 'no app link without a Settings save');
  bridge.dispose();
  assert.equal(win.count(), 0);
  app.close(); page.close();
});

test('slow hydration: a hello that arrived before React loaded is still answered', async () => {
  // The real early-capture script, run in an isolated context standing in for the page before hydration.
  const listeners = [];
  const sandbox = { location: { origin: ORIGIN }, addEventListener: (t, f) => t === 'message' && listeners.push(f) };
  sandbox.window = sandbox;
  vm.runInNewContext(EARLY_CAPTURE_SCRIPT, sandbox);
  const { port1: app, port2: page } = new MessageChannel();
  const { port2: evilPort } = new MessageChannel();
  listeners.forEach((f) => f({ origin: 'https://evil.example', data: TWA_HELLO, ports: [evilPort] }));
  listeners.forEach((f) => f({ origin: ORIGIN, data: 'other', ports: [evilPort] }));
  listeners.forEach((f) => f({ origin: ORIGIN, data: TWA_HELLO, ports: [page] }));
  assert.equal(sandbox.__mavsTwaPorts.length, 1, 'only the same-origin hello is queued');

  // React loads later; the bridge takes over the queued port and replies immediately.
  const win = Object.assign(fakeWindow(), { __mavsTwaPorts: sandbox.__mavsTwaPorts });
  const bridge = connectAppearanceBridge(win, fakeDocument(), () => 'dark');
  assert.equal(await next(app), 'mavs-appearance/1 dark /settings');
  // The app re-sends its hello on the port while it waits; each one gets an answer.
  app.postMessage(TWA_HELLO);
  assert.equal(await next(app), 'mavs-appearance/1 dark /settings');
  bridge.dispose(); app.close(); page.close(); evilPort.close();
});

test('after a Settings save the page opens the app link once; never without the save, late, or without activation', async () => {
  const setup = (opts) => {
    const win = fakeWindow(opts), doc = fakeDocument();
    let t = 1000, choice = 'dark';
    const bridge = connectAppearanceBridge(win, doc, () => choice, () => t);
    const { port1: app, port2: page } = new MessageChannel();
    win.emit({ origin: ORIGIN, data: TWA_HELLO, ports: [page] });
    return { win, doc, bridge, app, page, set: (c) => { choice = c; }, tick: (ms) => { t += ms; } };
  };
  // Saved in Settings, switch shows up 1.5 s later while the tap is still active: open the app link.
  let s = setup();
  s.doc.submit('prefs-appearance'); s.tick(1500); s.set('light'); s.bridge.report();
  assert.deepEqual(s.win.location.assigned, ['intent://appearance?mode=light&path=%2Fsettings#Intent;scheme=myavspace-app;package=com.myavspace.app;end']);
  s.set('dark'); s.bridge.report();
  assert.equal(s.win.location.assigned.length, 1, 'one link per save');
  s.bridge.dispose(); s.app.close(); s.page.close();
  // Another form, too late, or no user activation: no link (the app still learns the mode for its next launch).
  for (const [label, opts, act] of [
    ['other form', {}, (x) => x.doc.submit('prefs-messages')],
    ['too late', {}, (x) => { x.doc.submit('prefs-appearance'); x.tick(APPLY_WINDOW_MS + 1); }],
    ['no activation', { activation: false }, (x) => x.doc.submit('prefs-appearance')],
  ]) {
    s = setup(opts); act(s); s.set('light'); s.bridge.report();
    assert.deepEqual(s.win.location.assigned, [], label);
    s.bridge.dispose(); s.app.close(); s.page.close();
  }
});

test('fallback: the app says the bars do not match yet, so the page offers an apply link (both report orders)', async () => {
  assert.equal(parsePendingMessage('mavs-appearance-pending/1 dark'), 'dark');
  for (const bad of ['mavs-appearance-pending/1 Dark', 'mavs-appearance-pending/2 dark', 'mavs-appearance-pending/1 dark /', 'mavs-appearance-pending/1', 7]) {
    assert.equal(parsePendingMessage(bad), null, String(bad));
  }
  const win = fakeWindow({ activation: false }), doc = fakeDocument();   // the automatic link was not possible
  let choice = 'light';
  const seen = [];
  const bridge = connectAppearanceBridge(win, doc, () => choice, Date.now, (link) => seen.push(link));
  const { port1: app, port2: page } = new MessageChannel();
  const wait = () => new Promise((r) => setTimeout(r, 20));
  win.emit({ origin: ORIGIN, data: TWA_HELLO, ports: [page] });
  assert.equal(await next(app), 'mavs-appearance/1 light /settings');
  doc.submit('prefs-appearance'); choice = 'dark'; bridge.report();
  assert.equal(await next(app), 'mavs-appearance/1 dark /settings', 'the report reaches the app');
  assert.deepEqual(win.location.assigned, [], 'no automatic link without activation');
  app.postMessage('mavs-appearance-pending/1 light'); await wait();       // stale: the page shows Dark now
  assert.deepEqual(seen.filter(Boolean), [], 'a pending message for another mode is ignored');
  app.postMessage('mavs-appearance-pending/1 dark'); await wait();
  assert.equal(seen.at(-1), 'intent://appearance?mode=dark&path=%2Fsettings#Intent;scheme=myavspace-app;package=com.myavspace.app;end');
  choice = 'system'; bridge.report(); await next(app);
  assert.equal(seen.at(-1), null, 'another switch clears the old apply link');
  bridge.dispose();
  assert.equal(seen.at(-1), null, 'closing the bridge clears it too');
  app.close(); page.close();
});

test('outside the Android app the bridge stays silent', () => {
  const win = fakeWindow();
  const bridge = connectAppearanceBridge(win, fakeDocument(), () => 'dark');
  bridge.report(); bridge.report();
  assert.deepEqual(win.location.assigned, []);
  bridge.dispose();
});

test('wiring: early capture runs before React with the CSP nonce; SystemBars hands over to the bridge', () => {
  const layout = readFileSync(new URL('../../src/app/layout.tsx', import.meta.url), 'utf8');
  const comp = readFileSync(new URL('../../src/app/SystemBars.tsx', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../../src/app/settings/page.tsx', import.meta.url), 'utf8');
  assert.match(layout, /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: EARLY_CAPTURE_SCRIPT \}\} \/>/);
  assert.ok(layout.indexOf('EARLY_CAPTURE_SCRIPT }}') < layout.indexOf('<body>'), 'in <head>, before the app');
  assert.match(layout, /\/'nonce-\(\[\^'\]\+\)'\/\.exec\(h\.get\("content-security-policy"\)/);
  assert.match(comp, /const bridge = connectAppearanceBridge\(window, document, choice, Date\.now, setApplyLink\);/);
  assert.match(comp, /<a className="btn pri" href=\{applyLink\}/, 'fallback is a plain link the person taps');
  assert.match(comp, /env\(safe-area-inset-bottom\)/, 'fallback stays clear of the bottom menu and navigation area');
  assert.match(comp, /switched\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \["data-app-theme"\] \}\);/);
  assert.match(comp, /bridge\.dispose\(\);/);
  assert.match(settings, /id="prefs-appearance"/, 'the Settings form the bridge watches');
  assert.doesNotMatch(EARLY_CAPTURE_SCRIPT, /postMessage|location\.(assign|href)|document\.cookie/, 'early script only queues the port');
});

test('Android prototype: no background starts, no relaunch from messages, no link capture', () => {
  const read = (p) => readFileSync(new URL('../../android/' + p, import.meta.url), 'utf8');
  const src = (f) => read('app/src/main/java/com/myavspace/app/' + f);
  const policy = src('AppearancePolicy.java'), ctrl = src('TwaController.java'), launcher = src('LauncherActivity.java'), link = src('AppearanceActivity.java');
  const manifest = read('app/src/main/AndroidManifest.xml');
  const lib = readFileSync(new URL('../../src/lib/twa-bridge.ts', import.meta.url), 'utf8');
  assert.match(policy, /LIGHT_BACKGROUND = 0xFFF4F4F6;/);
  assert.match(policy, /DARK_BACKGROUND = 0xFF0A090F;/);
  const java = (name) => policy.match(new RegExp(name + ' =\\s*Pattern\\.compile\\("(.*)"\\)'))[1].replace(/\\\\/g, '\\');
  const ts = (name) => lib.match(new RegExp('const ' + name + ' = \\/(.*)\\/;'))[1].replace(/\\\//g, '/');
  assert.equal(java('PATH'), ts('PATH'), 'same path rule on both sides');
  assert.equal(java('NO_RELAUNCH').replace('(?:/.*)?$', ''), ts('NO_RELAUNCH').replace('(?:/|$)', ''), 'same protected pages on both sides');
  // Chrome is only started from a visible activity passed in, never from the application context.
  assert.doesNotMatch(ctrl, /app\.startActivity/);
  assert.match(ctrl, /from\.startActivity\(intent\);/);
  const onPost = ctrl.slice(ctrl.indexOf('public void onPostMessage'), ctrl.indexOf('private static CustomTabColorSchemeParams'));
  assert.doesNotMatch(onPost, /\b(?:open|launch|fallback)\(|startActivity/, 'messages never start anything');
  assert.doesNotMatch(launcher, /finish\(\)/, 'launcher waits for Chrome; TwaController closes it');
  assert.match(launcher, /launch\(this, "\/"\)/, 'home screen always opens the start page');
  assert.match(link, /parseLink\(data\.getQueryParameter\("mode"\), data\.getQueryParameter\("path"\)\)/);
  assert.match(link, /if \(request == null \|\| !twa\.applyFromLink\(request\.mode\)\) \{ finish\(\); return; \}/, 'link decides by the applied scheme');
  assert.doesNotMatch(link + ctrl, /savedMode\(\)|needsRelaunch/, 'no decision compares against the saved mode');
  assert.match(ctrl, /from\.startActivity\(intent\);\s*state\.onLaunched\(mode\);/, 'applied scheme recorded only when Chrome is started');
  assert.match(onPost, /session\.postMessage\(AppearancePolicy\.pendingMessage\(request\.mode\), null\)/, 'mismatch is reported back to the page');
  assert.match(ctrl, /private final Runnable timeout = this::connectTimedOut;/);
  assert.doesNotMatch(ctrl.replace('private final Runnable timeout = this::connectTimedOut;', ''), /this::connectTimedOut/, 'timeout cancellable');
  assert.doesNotMatch(ctrl, /--pri|7a12c9|9333ea|8208c9/i, 'brand colors stay on the page header and bottom menu');
  assert.match(manifest, /androidx\.browser\.customtabs\.PostMessageService/);
  assert.match(manifest, /<data android:scheme="myavspace-app" android:host="appearance" \/>/);
  assert.doesNotMatch(manifest, /android:scheme="https?"|android:autoVerify/, 'no web-link capture: email links keep opening in Chrome');
  assert.doesNotMatch(read('app/build.gradle.kts'), /signingConfig|storePassword/, 'no signing material in the repo');
});

test('Android CI stays a proposal: inactive, read-only, no secrets, no signing, no publishing', () => {
  const p = readFileSync(new URL('../../android/ci/android-build.yml.proposed', import.meta.url), 'utf8');
  // Only the reviewed proposal may ever be active, byte for byte (the activation PR copies it unchanged).
  for (const f of readdirSync(new URL('../../.github/workflows/', import.meta.url)).filter((x) => /android/i.test(x))) {
    assert.equal(f, 'android-build.yml', f);
    assert.equal(readFileSync(new URL('../../.github/workflows/' + f, import.meta.url), 'utf8'), p, 'active Android workflow is exactly the proposal');
  }
  assert.match(p, /- "\.github\/workflows\/android-build\.yml"/, 'triggers on changes to itself');
  assert.match(p, /- "android\/\*\*"/);
  assert.doesNotMatch(p, /branches:/, 'runs whatever the base branch, so also on the PR into #138');
  assert.match(p, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(p, /if: github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.draft == false/, 'nothing runs while the PR is a draft');
  assert.match(p, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(p, /secrets\.|pull_request_target|contents: write|id-token|keystore|signingConfig|play publish|vercel/i);
  assert.match(p, /gradle-version: "8\.9"/, 'AGP 8.7 needs Gradle 8.9+');
  assert.match(p, /"platforms;android-35"/, 'AGP 8.7 supports up to API 35');
  assert.match(p, /check_bars\.py selftest/);
  assert.match(p, /retention-days: 7/);
});

test('device check: the tool measures the bars itself; "launched" is only an assumption', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('python3', ['-I', new URL('../../android/device-test/check_bars.py', import.meta.url).pathname, 'selftest'], { encoding: 'utf8', timeout: 120000 });
  if (r.error) return;   // no python3 here: the proposed Android CI job runs the same self-test
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /SELFTEST OK/);
  const tool = readFileSync(new URL('../../android/device-test/check_bars.py', import.meta.url), 'utf8');
  assert.doesNotMatch(tool, /"logcat", "-c"|logcat -c/, 'logs are never cleared');
  assert.match(tool, /return adb\("shell", " "\.join\(shlex\.quote\(a\) for a in argv\)\)/, 'every shell argument quoted for the phone');
  assert.doesNotMatch(tool, /adb\("shell", "am"|adb\("shell", "cmd"/, 'no unquoted shell calls');
  assert.match(tool, /finally:\n        report\["restore"\] = restore_phone_mode\(original\)/, 'phone setting restored even on failure');
  assert.match(tool, /if not report\["restore"\]\["ok"\]:\n            print_restore_problem/, 'a failed restore is announced, also after a crash');
  assert.match(tool, /if not report\["restore"\]\["ok"\]:\n        return 3/, 'a failed restore never exits 0');
  assert.match(tool, /PHONE APPEARANCE NOT RESTORED/);
  assert.match(tool, /checks = \{"phone_mode": got_night == want_night, "browser_in_front": front\.split\("\/", 1\)\[0\] == browser, "bar_color": close\(got, want\)\}/);
  assert.match(tool, /PHASE A = CUSTOM TAB COLOR TEST/);
  assert.match(tool, /choices=\["A", "B"\], required=True/, 'the phase must be chosen explicitly');
  const state = readFileSync(new URL('../../android/app/src/main/java/com/myavspace/app/AppearanceState.java', import.meta.url), 'utf8');
  assert.match(state, /LAUNCH ASSUMPTION/);
  assert.doesNotMatch(state, /\bapplied\b/, 'no wording that claims the bars were applied');
});
