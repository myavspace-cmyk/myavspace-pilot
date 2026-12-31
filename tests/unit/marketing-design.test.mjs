import test from "node:test";
import assert from "node:assert/strict";
import { decodeDesign, encodeDesign, isDesignBody, normalizeDesign, presets, renderMarketing, safeLink } from "../../supabase/functions/_shared/marketing-design.ts";

const sample = () => structuredClone(presets.weekly.design);
const options = { appUrl: "https://myavspace.app", name: "MyAVSpace", subject: "Weekly", button: "Open", link: "/messages", first: "Alex", unsubscribe: "/unsubscribe?t=abc" };

test("designs round-trip Unicode and preserve personalization for the queue", () => {
  const d = sample(); d.headline = "Live events 🎚️ — {{first_name}}";
  const encoded = encodeDesign(d);
  assert.ok(isDesignBody(encoded));
  assert.ok(encoded.endsWith("\n{{first_name}}"));
  assert.deepEqual(decodeDesign(encoded), d);
  assert.equal(decodeDesign("MAVS-MARKETING-DESIGN-V1\ninvalid"), null);
  assert.equal(decodeDesign("plain text"), null);
});

test("links and colors cannot inject markup or executable URLs", () => {
  for (const u of ["javascript:alert(1)", "//evil.example", "/\\evil.example", "https://user:pass@example.com", "http://example.com"])
    assert.equal(safeLink(u), "");
  assert.equal(safeLink("/messages"), "/messages");
  assert.equal(safeLink("/image.png", true), "");
  const d = normalizeDesign({ ...sample(), accent: 'red" onclick="x', banner: "javascript:alert(1)" });
  assert.equal(d.accent, "#8208c9"); assert.equal(d.banner, "");
  const html = renderMarketing({ ...d, headline: '<img src=x onerror=alert(1)> {{first_name}}' }, { ...options, first: '<b>"' }).html;
  assert.ok(!html.includes("<img src=x")); assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("&lt;b&gt;&quot;"));
});

test("render includes section links, plain text and unsubscribe", () => {
  const d = sample(); d.sections = [{ heading: "News", text: "Hello {{first_name}}", label: "Read", url: "/messages" }];
  const out = renderMarketing(d, options);
  assert.ok(out.html.includes("Hello Alex"));
  assert.ok(out.html.includes("https://myavspace.app/unsubscribe?t=abc"));
  assert.ok(out.text.includes("Read: https://myavspace.app/messages"));
  assert.ok(out.text.includes("Unsubscribe:"));
});
