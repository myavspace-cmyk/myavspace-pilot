import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { absUrl, fillTemplate, renderTransactional } from "../../supabase/functions/_shared/transactional-email.ts";
import { svixSign, svixVerify } from "../../supabase/functions/_shared/svix.ts";

const read = (p) => readFileSync(p, "utf8");
const APP = "https://myavspace.app";
const job = (o = {}) => ({ type: "offer_received", category: "transaction", subject: "New offer", body: "Hi", button: "Open", link: "/schedule",
  unsub_token: null, unsub_cat: null, settings: { platform_name: "MyAVSpace" }, ...o });
const MIG = "supabase/migrations/20270101230020_email_improvements.sql";

test("layout escapes text and only links to https or site paths", () => {
  const { html, text } = renderTransactional(job({ subject: '<script>x</script>', body: 'Hi <b>"x"</b>\n\n[bad](javascript:alert(1)) [ok](/events/1)', button: '<i>Go</i>' }), APP);
  assert.ok(!html.includes("<script>") && html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<b>\"x\"</b>") && !/href="javascript:/i.test(html));
  assert.ok(html.includes(`href="${APP}/events/1"`));
  assert.ok(html.includes("&lt;i&gt;Go&lt;/i&gt;"));
  assert.match(text, /<i>Go<\/i>: https:\/\/myavspace\.app\/schedule/);
  for (const bad of ["//evil.example", "/\\evil.example", "http://x.com", "https://user@evil.example", "javascript:alert(1)"])
    assert.equal(absUrl(bad, APP), APP + "/notifications", bad);
  assert.equal(absUrl("https://pay.example.com/i?x=1", APP), "https://pay.example.com/i?x=1");
});

test("footers: daily summary, reminders carry an unsubscribe link, work emails don't", () => {
  assert.match(renderTransactional(job({ type: "daily_digest" }), APP).html, /one daily summary because you chose it/);
  const r = renderTransactional(job({ category: "reminder", unsub_token: "a".repeat(64), unsub_cat: "reminders" }), APP);
  assert.equal(r.unsub, `${APP}/unsubscribe?t=${"a".repeat(64)}&c=reminders`);
  assert.ok(r.html.includes(`unsubscribe?t=${"a".repeat(64)}&amp;c=reminders`));
  assert.equal(renderTransactional(job(), APP).unsub, null);
  assert.doesNotMatch(renderTransactional(job({ type: "invoice_share" }), APP).html, /Email preferences/);
});

test("preview fills the same placeholders as the database", () => {
  const sql = read(MIG);
  const fill = sql.slice(sql.indexOf("create or replace function public.email_fill("), sql.indexOf("$$;", sql.indexOf("create or replace function public.email_fill(")));
  const dbKeys = [...fill.matchAll(/'\{\{(\w+)\}\}'/g)].map((m) => m[1]).sort();
  const ts = read("supabase/functions/_shared/transactional-email.ts");
  const tsKeys = [...ts.matchAll(/split\("\{\{(\w+)\}\}"\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(tsKeys, dbKeys);
  assert.equal(fillTemplate("{{first_name}}: {{title}} {{items}}", { title: "T", items: "- a" }, "", "X"), "there: T - a");
});

test("webhook signatures: valid passes; tampered, stale, wrong secret or missing headers fail", async () => {
  const secret = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
  const ts = "1800000000", body = '{"type":"email.bounced"}';
  const sig = await svixSign(secret, "msg_1", ts, body);
  const h = { id: "msg_1", timestamp: ts, signature: `v1,wrong v1,${sig}` };
  assert.equal(await svixVerify(secret, h, body, 1800000100), true);
  assert.equal(await svixVerify(secret, h, body + " ", 1800000100), false);
  assert.equal(await svixVerify(secret, h, body, 1800000400), false);
  assert.equal(await svixVerify("whsec_" + Buffer.from("other-secret-other-secret-12345").toString("base64"), h, body, 1800000100), false);
  assert.equal(await svixVerify(secret, { ...h, signature: null }, body, 1800000100), false);
  assert.equal(await svixVerify("", h, body, 1800000100), false);
});

test("database: worker-only functions, patched functions checked, kick is statement-level and debounced", () => {
  const sql = read(MIG);
  assert.match(sql, /grant execute on function public\.email_event\(text,text,text,text\[\],text,text\) to service_role;/);
  assert.match(sql, /revoke execute on function public\.email_block_reason\(uuid,text,text\), public\.email_failure_check\(\), public\.email_event/);
  assert.match(sql, /raise exception 'email_claim changed since this migration was written; update the patch'/);
  assert.match(sql, /raise exception 'admin_email_overview changed since this migration was written; update the patch'/);
  assert.match(sql, /referencing new table as new_rows\s+for each statement execute function public\.trg_email_kick_soon\(\)/);
  assert.match(sql, /last_kick_at < now\(\) - interval '3 seconds'/);
  assert.doesNotMatch(sql, /\bdrop\s+(table|function|trigger)\b|\bdelete\s+from\b/i);
});

test("edge functions: webhook verifies before touching the database; worker uses the shared layout", () => {
  const w = read("supabase/functions/email-events/index.ts");
  assert.ok(w.indexOf("svixVerify(") < w.indexOf("createClient("));
  assert.match(w, /if \(!ok\) return new Response\("Invalid signature", \{ status: 401 \}\);/);
  assert.match(read("supabase/functions/send-email/index.ts"), /return renderTransactional\(\{ \.\.\.j, design: override \?\? designs\[j\.type\] \?\? designs\.global \}, APP_URL\);/);
  assert.match(read("src/lib/transactional-email.ts"), /export \* from "..\/..\/supabase\/functions\/_shared\/transactional-email"/);
});

test("settings and admin pages: digest and per-reminder choices, preview, do-not-email list", () => {
  const actions = read("src/app/settings/actions.ts");
  assert.match(actions, /sb\.rpc\("set_email_choices", \{ p_off: shown\.filter\(\(k\) => !on\.has\(k\)\), p_digest: f\.get\("digest"\) === "1" \}\)/);
  const page = read("src/app/settings/page.tsx");
  assert.match(page, /data-testid=\{`pref-digest-\$\{v\}`\}/);
  assert.match(page, /flexWrap: "nowrap"/);
  assert.match(read("src/app/admin/email/TemplateFields.tsx"), /<iframe title="Email preview" sandbox=""/);
  assert.match(read("src/app/admin/email/suppressions/page.tsx"), /admin_email_suppressions/);
});


