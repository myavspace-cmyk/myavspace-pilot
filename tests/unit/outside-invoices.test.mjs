import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KINDS, outsideDoc, sharedDoc } from "../../src/lib/invoice-doc.ts";

const read = (f) => readFileSync(f, "utf8");
const mig = read("supabase/migrations/20261231060000_outside_invoices.sql");

test("outside invoice document: client and address, tax, paid note for the sender, back to the list", () => {
  const d = outsideDoc({ number: "OI-1001", lines: [{ label: "A1 audio", qty: 10, rate: 55, amount: 550 }, { label: "Mileage", qty: 1, rate: 42.5 }], subtotal: 592.5,
    tax_rate: 7, total: 633.98, due_date: "2027-01-15", notes: "Net 15", status: "paid", sent_at: "2026-12-31T20:00:00Z", created_at: "2026-12-30T10:00:00Z",
    paid_at: "2027-01-10T12:00:00Z", paid_note: "Check #1042", client_name: "Harbor Hotel", client_address: "1 Pier Rd" }, { from: "Fran Tech" });
  assert.equal(d.kind, "outside");
  assert.equal(d.to, "Harbor Hotel");
  assert.equal(d.toAddress, "1 Pier Rd");
  assert.equal(d.tax, 41.48);
  assert.equal(d.issued, "2026-12-31");
  assert.equal(d.paid, "2027-01-10 · Check #1042");
  assert.equal(d.back, "/invoices#outside");
  assert.ok(KINDS.includes("outside"));
  const shared = sharedDoc({ kind: "outside", number: "OI-1001", status: "sent", lines: [], subtotal: 100, tax_rate: 0, total: 100, due_date: null, notes: null,
    issued: null, paid_at: null, from: "Fran Tech", to: "Harbor Hotel", to_address: "1 Pier Rd", expires_at: "" });
  assert.equal(shared.toAddress, "1 Pier Rd");
  assert.equal(shared.back, "");
});

test("switch: nothing shows or works unless outside_invoices is on; freelancers only (database decides)", () => {
  const list = read("src/app/invoices/page.tsx");
  assert.match(list, /const outsideOn = featureOn\("outside_invoices"\);/);
  assert.match(list, /\{outsideOn && oa === true && \(/);
  const editor = read("src/app/invoices/outside/[id]/page.tsx");
  assert.match(editor, /if \(!featureOn\("outside_invoices"\)\) notFound\(\);/);
  assert.match(editor, /if \(allowed !== true\) \{/);
  assert.match(editor, /if \(x && x\.status !== "draft"\) redirect\(`\/invoices\/print\/outside\/\$\{x\.id\}`\);/);
  const actions = read("src/app/invoices/outside/actions.ts");
  assert.equal((actions.match(/if \(!featureOn\("outside_invoices"\)\) redirect\("\/invoices"\);/g) ?? []).length, 2);
  const print = read("src/app/invoices/print/[kind]/[id]/page.tsx");
  assert.match(print, /if \(kind === "outside"\) \{[\s\S]*?if \(!featureOn\("outside_invoices"\)\) notFound\(\);[\s\S]*?sb\.rpc\("outside_invoice_get", \{ p_id: id \}\)/);
  for (const f of [list, editor, actions, print]) assert.doesNotMatch(f, /service_role|SERVICE_ROLE|createAdmin/);
});

test("totals come from the database; the editor's total is only a preview", () => {
  assert.match(mig, /out := out \|\| jsonb_build_array\(jsonb_build_object\('label', lbl, 'qty', round\(q, 2\), 'rate', round\(r, 2\), 'amount', round\(round\(q, 2\) \* round\(r, 2\), 2\)\)\);/);
  assert.match(mig, /total = round\(sub \* \(1 \+ tax \/ 100\), 2\)/);
  assert.match(read("src/app/invoices/outside/[id]/LinesEditor.tsx"), /the running total here is only a preview/);
});

test("database rules (checked on a throwaway database by tests/db/outside-invoices)", () => {
  assert.match(mig, /exists \(select 1 from public\.labor_roster r where r\.user_id = \(select auth\.uid\(\)\) and not r\.staff\)/);
  assert.match(mig, /revoke all on public\.outside_clients, public\.outside_invoices from public, anon, authenticated;/);
  assert.match(mig, /check \(kind in \('client','labor','crew','outside'\)\)/);
  assert.doesNotMatch(mig, /to anon/);
  // The link shows no payment note and no account id.
  const doc = mig.slice(mig.indexOf("create or replace function public.invoice_share_doc("));
  const branch = doc.slice(doc.indexOf("elsif p_kind = 'outside'"), doc.indexOf("end if;", doc.indexOf("elsif p_kind = 'outside'")));
  assert.doesNotMatch(branch.slice(0, branch.indexOf(" into d ")), /paid_note|user_id/);
});

test("the rollback restores the invoice email functions exactly", () => {
  const fn = (src, name) => { const a = src.indexOf(`create or replace function public.${name}(`); return src.slice(a, src.indexOf("end $$;", a) + 7); };
  const prev = read("supabase/migrations/20261231050000_invoice_email.sql");
  const rb = read("supabase/rollback/20261231060000_outside_invoices_rollback.sql");
  for (const n of ["invoice_share_sender_ok", "invoice_share_doc"]) assert.equal(fn(rb, n), fn(prev, n), n);
});

test("independent freelancers (no company, no roster) can use it too; in-house staff and company accounts can't", () => {
  const fix = read("supabase/migrations/20261231070000_outside_invoices_independents.sql");
  assert.match(fix, /exists \(select 1 from public\.labor_roster r where r\.user_id = \(select auth\.uid\(\)\) and not r\.staff\)\s*or \(not exists \(select 1 from public\.memberships m where m\.user_id = \(select auth\.uid\(\)\)\)\s*and not exists \(select 1 from public\.labor_roster r where r\.user_id = \(select auth\.uid\(\)\)\)\)/);
  const a = (src) => { const i = src.indexOf("create or replace function public.outside_invoice_allowed("); return src.slice(i, src.indexOf("$$;", src.indexOf("as $$", i)) + 3); };
  assert.equal(a(read("supabase/rollback/20261231070000_outside_invoices_independents_rollback.sql")), a(mig));
});
