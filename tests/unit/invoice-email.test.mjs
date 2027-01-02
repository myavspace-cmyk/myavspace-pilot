import { renderTransactional } from "../../supabase/functions/_shared/transactional-email.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sharedDoc } from "../../src/lib/invoice-doc.ts";

const read = (f) => readFileSync(f, "utf8");
const mig = read("supabase/migrations/20261231050000_invoice_email.sql");
const fnText = (src, name) => { const a = src.indexOf(`create or replace function public.${name}(`); return src.slice(a, src.indexOf("end $$;", a) + 7); };

test("the private link shows the same document, with no way back into the app and no payment notes", () => {
  const d = sharedDoc({ kind: "client", invoice_kind: "deposit", number: "INV-1042", status: "paid", lines: [{ label: "A1", qty: 2, rate: 650 }], subtotal: 1300,
    tax_rate: 7, total: 1391, due_date: "2027-01-15", notes: "Net 15", issued: "2026-12-31T20:00:00+00:00", paid_at: "2027-01-10T15:00:00+00:00",
    show: "NYE Gala", from: "Acme Production", to: "Bright Events", expires_at: "2027-01-30T00:00:00+00:00" }, "Dec 31");
  assert.equal(d.heading, "Deposit invoice");
  assert.equal(d.issued, "2026-12-31");
  assert.equal(d.tax, 91);
  assert.equal(d.paid, "2027-01-10");
  assert.equal(d.back, "");
  assert.equal(sharedDoc({ kind: "labor", number: "LI-7", status: "sent", lines: [], subtotal: 300, tax_rate: 0, total: 300, due_date: "2027-01-30", notes: null,
    issued: null, paid_at: null, show: "Expo", from: "Crew Co", to: "Acme", expires_at: "" }).heading, "Labor invoice");
  assert.equal(sharedDoc({ kind: "crew", number: "CI-3", status: "sent", lines: [], subtotal: 320, tax_rate: 0, total: 320, due_date: null, notes: null,
    issued: null, paid_at: null, from: "Sam Tech", to: "Crew Co", expires_at: "" }).due, null);
});

test("email_claim changes by exactly one field (reply_to); the rollback restores both functions as they were", () => {
  const prev = fnText(read("supabase/migrations/20261231030000_marketing_send_hold.sql"), "email_claim");
  const next = fnText(mig, "email_claim");
  assert.equal(next.replace(", 'reply_to', r.vars ->> 'reply_to',", ","), prev);
  const rb = read("supabase/rollback/20261231050000_invoice_email_rollback.sql");
  assert.equal(fnText(rb, "email_claim"), prev);
  const e = read("supabase/migrations/20261208161342_email_notifications.sql");
  const fill = e.slice(e.indexOf("create or replace function public.email_fill("), e.indexOf("$$;", e.indexOf("as $$", e.indexOf("create or replace function public.email_fill("))) + 3);
  assert.ok(rb.includes(fill));
});

test("the worker: replies go to the sender only for invoice emails, and their footer fits someone outside MyAVSpace", () => {
  const w = read("supabase/functions/send-email/index.ts");
  assert.match(w, /if \(SHARED\(j\) && j\.reply_to && EMAIL_RE\.test\(j\.reply_to\)\) payload\.reply_to = j\.reply_to;\s*else if \(env\("EMAIL_REPLY_TO"\)\) payload\.reply_to = env\("EMAIL_REPLY_TO"\);/);
  assert.match(w, /const SHARED = \(j: Job\) => isShared\(j\);/);
  // The layout moved to _shared/transactional-email.ts (also used by the admin preview).
  const t = read("supabase/functions/_shared/transactional-email.ts");
  assert.match(t, /export const isShared = \(j: Pick<EmailJob, "type">\) => j\.type === "invoice_share";/);
  const sample = { category: "transaction", subject: "Invoice", body: "Hello", button: "View", link: "/invoice", settings: {} };
  assert.doesNotMatch(renderTransactional({ ...sample, type: "invoice_share" }, "https://myavspace.app").html, /Email preferences/);
  assert.match(renderTransactional({ ...sample, type: "invoice_sent" }, "https://myavspace.app").html, /Email preferences/);
});

test("switch and access: off unless invoice_email is on; only the side that sent it sees the form", () => {
  const page = read("src/app/invoices/print/[kind]/[id]/page.tsx");
  assert.match(page, /const email = featureOn\("invoice_email"\) && d\.canSend;/);
  assert.match(page, /canSend: role === "production" && access\.write && OUT\.includes\(inv\.status\)/);
  assert.match(page, /canSend: sender && OUT\.includes\(inv\.status\)/);
  assert.match(page, /canSend: own && OUT\.includes\(inv\.status\)/);
  assert.match(page, /\{email && <EmailInvoice /);
  const actions = read("src/app/invoices/print/[kind]/[id]/actions.ts");
  assert.equal((actions.match(/if \(!featureOn\("invoice_email"\) \|\|/g) ?? []).length, 2);
  assert.match(actions, /sb\.rpc\("invoice_share_send", \{ p_kind: kind, p_id: id, p_to: v\(f, "to"\)\.slice\(0, 300\) \}\)/);
  assert.doesNotMatch(actions + page, /service_role|SERVICE_ROLE|createAdmin/);
});

test("the link page: public path, no-index, no referrer, nothing but the invoice", () => {
  assert.match(read("src/proxy.ts"), /"\/p\/", "\/invoice-link\/", "\/maintenance"/);
  const link = read("src/app/invoice-link/[token]/page.tsx");
  assert.match(link, /if \(!\/\^\[0-9a-f\]\{48\}\$\/\.test\(token\)\) return null;/);
  assert.match(link, /sb\.rpc\("invoice_share_view", \{ p_token: token \}\)/);
  assert.match(link, /robots: \{ index: false, follow: false \}, referrer: "no-referrer"/);
  assert.doesNotMatch(link, /href=|<Link|service_role|createAdmin/);
});

test("database rules (checked on a throwaway database by tests/db/invoice-email)", () => {
  assert.match(mig, /revoke all on public\.invoice_shares from public, anon, authenticated;/);
  assert.match(mig, /grant execute on function public\.invoice_share_view\(text\) to anon, authenticated;/);
  assert.match(mig, /interval '1 day'\) >= 20 then/);
  assert.match(mig, /interval '1 day'\) >= 5 then/);
  assert.match(mig, /interval '10 minutes'\) then/);
  assert.match(mig, /encode\(extensions\.digest\(tok, 'sha256'\), 'hex'\)/);
  assert.doesNotMatch(fnText(mig, "invoice_share_doc"), /paid_note/);
});
