// Unread notification badge in the menus: count source, live updates, display rules and styling.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const shell = readFileSync("src/app/Shell.tsx", "utf8");
const mobile = readFileSync("src/app/MobileMenu.tsx", "utf8");
const store = readFileSync("src/lib/unread-count.ts", "utf8");
const badge = readFileSync("src/app/UnreadBadge.tsx", "utf8");
const route = readFileSync("src/app/api/notifications/unread/route.ts", "utf8");
const css = readFileSync("src/app/globals.css", "utf8");
const sw = readFileSync("public/sw.js", "utf8");

let react = null;
try { react = { React: await import("react"), server: await import("react-dom/server") }; } catch { /* local run without node_modules */ }
const needsReact = { skip: react ? false : "react is not installed here (runs in CI after npm ci)" };

test("count is the signed-in person's own unread notifications, on the server and in the refresh endpoint", () => {
  // The shell's per-user reads live in src/lib/shell-data.ts (run once per request, only for a signed-in user).
  assert.match(readFileSync("src/lib/shell-data.ts", "utf8"), /sb\.from\("notifications"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("user_id", userId\)\.is\("read_at", null\)/);
  assert.match(shell, /const userData = user \? userShellData\(sb, user\.id\) : null;/);
  assert.match(route, /if \(!user\) return NextResponse\.json\(\{ count: null \}, \{ status: 401/);
  assert.match(route, /\.eq\("user_id", user\.id\)\.is\("read_at", null\)/);
  assert.match(route, /"Cache-Control": "no-store"/);
});

test("badge sits only on the Dashboard item, where notifications live: sidebar, phone drawer and bottom bar", () => {
  assert.match(shell, /\{label\}\{href === "\/" && <UnreadBadge initial=\{unread\} at=\{unreadAt\} \/>\}<\/Link>/);
  assert.match(shell, /unread=\{unread\} unreadAt=\{unreadAt\}/);
  assert.match(mobile, /\{i\.label\}\{i\.href === "\/" && <UnreadBadge initial=\{unread\} at=\{unreadAt\} \/>\}/);
});

test("count updates automatically: polling while visible, on return to the tab, on phone alerts, and from each server render", () => {
  assert.match(store, /const POLL_MS = 30_000;/);
  assert.match(store, /visibilitychange/);
  assert.match(store, /"mavs:unread-refresh"/);
  assert.match(store, /e\.data\?\.type === "mavs-notify"/);
  assert.match(sw, /c\.postMessage\(\{ type: "mavs-notify" \}\)/);
  assert.match(store, /if \(at !== stamp\) \{ stamp = at; setUnread\(initial\); \}/);
  assert.match(store, /\(\) => \(synced \? value : initial\), \(\) => initial\)/); // hydration matches the server render
});

test("purple circle, bold white centered number, same in light and dark", () => {
  const rule = css.match(/\.nav-badge\{[^}]+\}/)[0];
  for (const p of ["background:#7c3aed", "color:#fff", "font:700", "justify-content:center", "align-items:center", "border-radius:999px", "min-width:20px", "height:20px"]) assert.ok(rule.includes(p), p);
  assert.doesNotMatch(css, /prefers-color-scheme[^{]*\{[^}]*\.nav-badge/);
});

test("display: hidden at zero, 99+ above 99, screen-reader text", { ...needsReact }, async () => {
  const { badgeText } = await import("../../src/lib/unread-count.ts");
  assert.equal(badgeText(1), "1");
  assert.equal(badgeText(99), "99");
  assert.equal(badgeText(100), "99+");
  const { default: UnreadBadge } = await import("../../src/app/UnreadBadge.tsx");
  const html = (n) => react.server.renderToStaticMarkup(react.React.createElement(UnreadBadge, { initial: n, at: `t${n}` }));
  assert.equal(html(0), "");
  assert.match(html(3), /class="nav-badge"[^>]*><span aria-hidden="true">3<\/span><span class="sr-only">, 3 unread notifications<\/span>/);
  assert.match(html(150), /aria-hidden="true">99\+<\/span><span class="sr-only">, 150 unread/);
});

test("refresh: new count applied, failures and signed-out responses keep the last count", { ...needsReact }, async () => {
  const m = await import("../../src/lib/unread-count.ts");
  globalThis.document = { visibilityState: "visible", addEventListener() {} };
  const reply = (status, body, type = "application/json") => async () => ({ ok: status < 300, status, headers: { get: () => type }, json: async () => body });
  m.setUnread(2);
  globalThis.fetch = reply(200, { count: 5 }); await m.refreshUnread(); assert.equal(m.getUnread(), 5);
  globalThis.fetch = reply(200, { count: 0 }); await m.refreshUnread(); assert.equal(m.getUnread(), 0);
  m.setUnread(4);
  globalThis.fetch = reply(401, { count: null }); await m.refreshUnread(); assert.equal(m.getUnread(), 4);
  globalThis.fetch = reply(200, "<html>", "text/html"); await m.refreshUnread(); assert.equal(m.getUnread(), 4);
  globalThis.fetch = async () => { throw new Error("offline"); }; await m.refreshUnread(); assert.equal(m.getUnread(), 4);
  globalThis.document.visibilityState = "hidden"; globalThis.fetch = reply(200, { count: 9 }); await m.refreshUnread(); assert.equal(m.getUnread(), 4);
  m.setUnread(-3); assert.equal(m.getUnread(), 0);
});
