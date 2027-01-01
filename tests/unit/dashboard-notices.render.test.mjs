// Notifications on the dashboard (DashboardNotices) and the compact month calendar (MiniMonth) on company dashboards.
import { test } from "node:test";
import assert from "node:assert/strict";
let render, h, Notices, MiniMonth, datesInMonth, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ createElement: h } = await import("react"));
  ({ default: Notices } = await import("../../src/app/DashboardNotices.tsx"));
  ({ default: MiniMonth, datesInMonth } = await import("../../src/app/MiniMonth.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? "React/TypeScript not installed here" : false;
if (loadError && process.env.CI) throw loadError;
const n = (id, read) => ({ id, title: `Notice ${id}`, link: "/events/e1", read_at: read ? "2026-12-11T10:00:00Z" : null, created_at: "2026-12-11T09:00:00Z" });

test("notices: unread marked, at most five, each deletable, More at the bottom", { skip }, () => {
  const out = render(h(Notices, { items: [n("a"), n("b", true), n("c", true), n("d", true), n("e", true), n("f", true)], unread: 1, error: false }));
  assert.equal(out.match(/data-testid="dn-row"/g).length, 5); assert.equal(out.match(/aria-label="Delete notification: /g).length, 5); assert.equal(out.match(/dn-unread"/g).length >= 1, true);
  assert.match(out, /1 new/); assert.match(out, /data-testid="dn-mark-all"/); assert.match(out, /<\/div><a [^>]*href="\/notifications"[^>]*>More<\/a><\/section>/);
});
test("notices: empty and failed loads are different", { skip }, () => {
  assert.match(render(h(Notices, { items: [], unread: 0, error: false })), /No notifications yet/);
  const bad = render(h(Notices, { items: [], unread: null, error: true }));
  assert.match(bad, /load-error/); assert.doesNotMatch(bad, /No notifications yet|dn-mark-all/);
});
test("month: shows spanning months are clipped, needs win over shows, errors are said", { skip }, () => {
  assert.deepEqual(datesInMonth("2026-11-29", "2026-12-02", "2026-12"), ["2026-12-01", "2026-12-02"]);
  const out = render(h(MiniMonth, { where: "side", today: "2026-12-12", main: ["2026-12-20", "2026-12-21"], need: ["2026-12-21"], mainLabel: "Show day", needLabel: "Crew needed", href: "/schedule", error: "your shows" }));
  assert.match(out, /December 2026/); assert.match(out, /class="main" title="Show day"/); assert.match(out, /class="need" title="Crew needed"/);
  assert.match(out, /aria-current="date"/); assert.match(out, /calendar may be incomplete/); assert.equal(out.match(/<td/g).length % 7, 0);
});
