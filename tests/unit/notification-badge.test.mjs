import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const sw = readFileSync("public/sw.js", "utf8");
const badge = "/brand/notification-badge-v1.png";

test("notification badge is a 96px transparent PNG with a white logo source", () => {
  const png = readFileSync("public" + badge);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 96);
  assert.equal(png.readUInt32BE(20), 96);
  assert.equal(png[25], 6); // RGBA
  const svg = readFileSync("public/brand/notification-badge-v1.svg", "utf8");
  assert.match(svg, /fill="#ffffff"/);
  assert.doesNotMatch(svg, /<rect|<image|background/i);
});

test("every push notification uses the monochrome badge", async () => {
  for (const items of [[], [{ id: 1, title: "Hello", link: "/messages" }],
    [1, 2, 3, 4].map(id => ({ id, title: "Update", link: "/notifications" }))]) {
    const handlers = {};
    const shown = [];
    const self = {
      addEventListener: (name, fn) => { handlers[name] = fn; },
      registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
      clients: { matchAll: async () => [] },
    };
    runInNewContext(sw, { self, fetch: async () => ({
      ok: true, headers: { get: () => "application/json" }, json: async () => ({ items }),
    }) });
    let done;
    handlers.push({ waitUntil: p => { done = p; } });
    await done;
    assert.ok(shown.length > 0);
    for (const { options } of shown) {
      assert.equal(options.badge, badge);
      assert.equal(options.icon, "/app-icons/192");
    }
  }
});
