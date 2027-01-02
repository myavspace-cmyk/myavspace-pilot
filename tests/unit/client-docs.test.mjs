// Client quotes and invoices: line math, grouping, and the real document rendered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { docTotals, inkOn, printRows, rowAmount, safeColor } from "../../src/lib/client-doc.ts";
import ClientDocument from "../../src/app/billing/quotes/ClientDocument.tsx";

const row = (o = {}) => ({ area: "GS", position: "Stagehand", tech: "", call: "7 AM – 6 PM", qty: 1, hrs: 10, ot: 0, rate: 450, amount: 450, ...o });
const doc = (o = {}) => ({ id: "d", org_id: "o", kind: "quote", number: "Q-1001", rev: 1, status: "sent", client_name: "Summit Ridge", head: { event: "Expo" }, show_names: false, issued: "2026-11-25", due_date: null,
  days: [{ title: "Sunday | Setup", subtotal: 900, rows: [row({ tech: "Sam Tech" }), row({ tech: "Fran Tech" })] }], fee_pct: 10, deposit_pct: 50, deposit_received: 0, subtotal: 900, fee: 90, total: 990, notes: null,
  company: { name: "Coastline Crew Co", deposit_pay: "Deposit by check", final_pay: "Balance by ACH" }, ...o });
const html = (o) => renderToStaticMarkup(createElement(ClientDocument, { d: doc(o) }));

test("amounts: people x rate, overtime at 1.5x the hourly rate", () => {
  assert.equal(rowAmount({ qty: "8", hrs: "10", ot: "", rate: "450" }), 3600);
  assert.equal(rowAmount({ qty: "", hrs: "10", ot: "", rate: "700" }), 700);
  assert.equal(rowAmount({ qty: "2", hrs: "10", ot: "2", rate: "450" }), 1170);
  assert.deepEqual(docTotals({ total: 27802.5, deposit_pct: 50, deposit_received: 1000 }), { deposit: 13901.25, afterDeposit: 13901.25, due: 26802.5 });
});
test("grouping combines identical calls, keeps different ones, and never changes the source rows", () => {
  const rows = [row({ tech: "A" }), row({ tech: "B" }), row({ call: "5 PM – 10 PM" })];
  const out = printRows(rows, false);
  assert.deepEqual(out.map((r) => [r.qty, r.amount, r.tech]), [[2, 900, ""], [1, 450, ""]]);
  assert.equal(rows[0].qty, 1);
  assert.equal(printRows(rows, true).length, 3);
});
test("quote document: deposit and its own payment instructions only", () => {
  const h = html();
  assert.match(h, /Total estimated quote[\s\S]*\$990\.00/); assert.match(h, /50% deposit to book[\s\S]*\$495\.00/);
  assert.match(h, /Deposit by check/); assert.doesNotMatch(h, /Balance by ACH/); assert.doesNotMatch(h, /Sam Tech/);
});
test("invoice document: names only when chosen, deposit taken off, paid shows nothing due", () => {
  const inv = { kind: "invoice", number: "INV-1001", deposit_received: 400, due_date: "2027-01-10" };
  const h = html(inv);
  assert.match(h, /January 10, 2027/); assert.match(h, /Total invoice due[\s\S]*\$590\.00/); assert.match(h, /Balance by ACH/); assert.doesNotMatch(h, /Sam Tech|Deposit by check/);
  assert.match(html({ ...inv, show_names: true }), /Sam Tech/);
  assert.match(html({ ...inv, status: "paid" }), /Total invoice due[\s\S]*\$0\.00/);
});
test("colors are safe and readable; access is decided by the database", () => {
  assert.equal(safeColor("red;}"), "#8004c4"); assert.equal(inkOn("#8004c4"), "#ffffff"); assert.equal(inkOn("#ffee00"), "#000000");
  const m = readFileSync("supabase/migrations/20270102011500_client_quotes_invoices.sql", "utf8");
  assert.match(m, /revoke all on public\.client_doc_settings, public\.client_docs from public, anon, authenticated;/);
});
