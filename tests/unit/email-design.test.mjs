import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_EMAIL_DESIGN as D, EDITORIAL_EMAIL_DESIGN, normalizeEmailDesign, emailDesignIssues, resolveEmailDesign, emailImageUrl } from "../../supabase/functions/_shared/email-design.ts";
import { renderTransactional } from "../../supabase/functions/_shared/transactional-email.ts";
import { exportAuthEmail, AUTH_EMAILS } from "../../supabase/functions/_shared/email-auth-export.ts";
import { renderMarketing, presets } from "../../supabase/functions/_shared/marketing-design.ts";

const job = { type: "signup_admin", category: "transaction", subject: "New sign-up", body: "Hi Alex\n\n**New company**",
  button: "Review", link: "/notifications", settings: { platform_name: "MyAVSpace" } };
test("safe defaults and per-template precedence", () => {
  assert.deepEqual(normalizeEmailDesign(null), D);
  assert.deepEqual(resolveEmailDesign({ global: EDITORIAL_EMAIL_DESIGN, signup_admin: D }, "signup_admin"), D);
  assert.deepEqual(resolveEmailDesign({ global: EDITORIAL_EMAIL_DESIGN }, "other"), EDITORIAL_EMAIL_DESIGN);
  assert.deepEqual(emailDesignIssues(D), []);
  assert.ok(emailDesignIssues({ ...D, button: "#ffffff" }).length);
});
test("reject unsafe image URLs and CSS values", () => {
  for (const url of ["javascript:alert(1)", "http://example.com/a", "https://user:pass@example.com/a", "data:image/png,abc"]) assert.equal(emailImageUrl(url), "");
  const d = normalizeEmailDesign({ header: "red;display:none", width: 9000, bannerUrl: "javascript:bad" });
  assert.equal(d.header, D.header); assert.equal(d.width, D.width); assert.equal(d.bannerUrl, "");
});
test("transactional preview and output use the supplied design and escape text", () => {
  const html = renderTransactional({ ...job, design: { ...EDITORIAL_EMAIL_DESIGN, footerNote: "<script>x</script>", bannerUrl: "https://example.com/banner.png" } }, "https://myavspace.app").html;
  assert.match(html, /background:#ffffff/); assert.match(html, /banner.png/); assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/); assert.match(html, /Email preferences/);
});
test("auth exports retain only the appropriate protected tokens", () => {
  for (const key of Object.keys(AUTH_EMAILS)) {
    const html = exportAuthEmail(key, { ...D, footerNote: "{{ malicious }}" }, "https://myavspace.app");
    assert.match(html, /{{ \.Email }}/); assert.doesNotMatch(html, /{{ malicious }}/);
    assert.equal(html.includes("{{ .Token }}"), key === "reauthentication");
    assert.equal(html.includes("{{ .ConfirmationURL }}"), key !== "reauthentication");
    assert.equal(html.includes("{{ .NewEmail }}"), key === "email_change");
  }
});
test("marketing retains consent and inherits shared assets", () => {
  const { html } = renderMarketing(presets.weekly.design, { appUrl: "https://myavspace.app", name: "MyAVSpace",
    subject: "Weekly", button: "Open", link: "/messages", unsubscribe: "/unsubscribe?t=test", appearance: {
      ...D, logoUrl: "https://example.com/logo.png", bannerUrl: "https://example.com/banner.png", footerNote: "Crew news"
    } });
  assert.match(html, /logo.png/); assert.match(html, /banner.png/); assert.match(html, /Unsubscribe/); assert.match(html, /Crew news/);
});

test("migration protects design settings and requires a fresh Super Admin to save", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync("supabase/migrations/20270102070000_email_design.sql", "utf8");
  assert.match(sql, /alter table public\.email_design_settings enable row level security/);
  assert.match(sql, /perform public\.admin_require_super\(true\)/);
  assert.match(sql, /grant execute on function public\.email_design_worker\(\) to service_role/);
  assert.match(sql, /Design changed\. Reload and try again/);
  assert.match(sql, /revoke all on function public\.admin_email_design_get/);
});
