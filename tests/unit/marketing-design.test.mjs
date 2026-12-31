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

// ---- Delivery path, preview parity and contrast (review follow-up on #188) ----
import { readFileSync } from "node:fs";
import { contrastIssues, contrastRatio, previewUnsubscribe, renderDesignedJob, unsubscribeUrl } from "../../supabase/functions/_shared/marketing-design.ts";

const APP = "https://myavspace-pilot.vercel.app";
const SETTINGS = { platform_name: "MyAVSpace", mailing_address: "1 Stage Way, Chicago IL", support_email: "help@example.com" };
// What email_claim hands the worker for a Communications email: body with {{first_name}} replaced (replace() in SQL).
const claimed = (design, first, extra = {}) => ({ type: "announcement", subject: "Weekly", button: "Open", link: "/messages",
  body: encodeDesign(design).split("{{first_name}}").join(first), unsub_token: "a".repeat(64), unsub_cat: "announcements", settings: SETTINGS, ...extra });

test("delivery path: announcement + design renders the design for that recipient", () => {
  const d = sample(); d.intro = "Hi {{first_name}}"; d.sections = [{ heading: "News", text: "For {{first_name}}", label: "Read", url: "/gigs" }];
  const out = renderDesignedJob(claimed(d, "Jamie"), APP);
  assert.ok(out.html.includes("Hi Jamie") && out.html.includes("For Jamie"));
  assert.ok(out.html.includes(APP + "/brand-logo/header.png"), "logo from the real app address");
  assert.ok(out.html.includes(APP + "/gigs"), "app paths become absolute links");
  assert.equal(out.unsub, APP + "/unsubscribe?t=" + "a".repeat(64) + "&c=announcements", "unsubscribe for the List-Unsubscribe headers");
  assert.ok(out.html.includes('href="' + out.unsub.replace(/&/g, "&amp;") + '"') && out.text.includes("Unsubscribe: " + out.unsub), "link in HTML (escaped) and text");
  assert.ok(out.html.includes("1 Stage Way, Chicago IL") && out.text.includes("1 Stage Way, Chicago IL"), "postal address in both versions");
});

test("delivery path: only designed announcements; bad designs fail loudly; names are escaped", () => {
  assert.equal(renderDesignedJob(claimed(sample(), "Jamie", { type: "service_message" }), APP), null, "service emails keep the normal layout");
  assert.equal(renderDesignedJob(claimed(sample(), "Jamie", { body: "Plain **markdown**" }), APP), null);
  assert.throws(() => renderDesignedJob(claimed(sample(), "Jamie", { body: "MAVS-MARKETING-DESIGN-V1\n!!!\nJamie" }), APP), /Invalid marketing email design/);
  const d = sample(); d.intro = "Hi {{first_name}}";
  const out = renderDesignedJob(claimed(d, '<script>"x'), APP);
  assert.ok(!out.html.includes("<script>") && out.html.includes("&lt;script&gt;&quot;x"));
  assert.equal(renderDesignedJob(claimed(sample(), "Jamie", { unsub_token: null }), APP).unsub, null, "no member token, no unsubscribe link");
});

test("preview matches the delivered email for the same settings (only the unsubscribe token differs)", () => {
  const d = sample(); d.intro = "Hi {{first_name}}";
  const delivered = renderDesignedJob(claimed(d, "Alex", { unsub_token: "preview" }), APP);
  const preview = renderMarketing(d, { appUrl: APP, name: SETTINGS.platform_name, subject: "Weekly", button: "Open", link: "/messages", first: "Alex",
    unsubscribe: previewUnsubscribe(APP), address: SETTINGS.mailing_address, support: SETTINGS.support_email });
  assert.equal(preview.html, delivered.html);
  assert.equal(preview.text, delivered.text);
  assert.equal(previewUnsubscribe(APP), unsubscribeUrl(APP, "preview", "announcements"));
});

test("contrast: presets are readable; unreadable colours are reported", () => {
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff")), 21);
  for (const [k, p] of Object.entries(presets)) assert.deepEqual(contrastIssues(p.design), [], k);
  const bad = contrastIssues({ ...sample(), accent: "#ffd400", header: "#f0f0f0", text: "#bbbbbb" });
  assert.equal(bad.length, 3);
  assert.match(bad[0], /accent/); assert.match(bad[1], /header/); assert.match(bad[2], /text colour/);
});

test("app wiring: real settings in previews, contrast and postal address enforced before sending", () => {
  const read = (p) => readFileSync(p, "utf8");
  for (const f of ["src/app/admin/comms/MarketingDesignEditor.tsx", "src/app/admin/comms/[id]/page.tsx"])
    assert.ok(!read(f).includes('appUrl: "https://myavspace.app"'), `${f} no hard-coded preview host`);
  assert.match(read("src/app/admin/comms/MarketingDesignEditor.tsx"), /unsubscribe: previewUnsubscribe\(ctx\.appUrl\), address: ctx\.address, support: ctx\.support/);
  const a = read("src/app/admin/comms/actions.ts");
  assert.match(a, /const unreadable = contrastIssues\(design\);/);
  assert.match(a, /await ensureDesignReady\(sb, id, true\);\n  const \{ data, error \} = await sb\.rpc\("admin_comm_submit"/);
  assert.match(a, /if \(ok\) await ensureDesignReady\(sb, id, true\);/);
  assert.match(a, /if \(sending && m\.category === "marketing" && \(m\.channels \?\? \[\]\)\.includes\("email"\)\)/);
  const w = read("supabase/functions/send-email/index.ts");
  assert.match(w, /const designed = renderDesignedJob\(j, APP_URL\);\n  if \(designed\) return designed;/);
});
