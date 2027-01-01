import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientDoc, crewDoc, docLines, fileName, laborDoc } from "../../src/lib/invoice-doc.ts";

const page = readFileSync("src/app/invoices/print/[kind]/[id]/page.tsx", "utf8");

test("client invoice document: lines, tax, total, dates, parties, status", () => {
  const d = clientDoc({ number: "INV-1042", kind: "deposit", lines: [{ label: "A1 Audio", qty: 2, rate: 650 }, { label: "Gear", qty: 1, rate: "199.99" }],
    subtotal: "1499.99", tax_rate: "7", total: "1604.99", due_date: "2027-01-15", notes: "Net 15", status: "sent", sent_at: "2026-12-31T20:00:00Z",
    created_at: "2026-12-30T10:00:00Z", paid_at: null, paid_note: null }, { event: "e1", show: "NYE Gala", showDates: "Dec 31", from: "Acme Production", to: "Bright Events" });
  assert.equal(d.heading, "Deposit invoice");
  assert.deepEqual(d.lines.map((l) => l.amount), [1300, 199.99]);
  assert.equal(d.tax, 105);
  assert.equal(d.total, 1604.99);
  assert.equal(d.issued, "2026-12-31", "issued = sent date");
  assert.equal(d.statusLabel, "Open");
  assert.equal(d.back, "/events/e1/money");
  assert.equal(d.fileName, "Invoice INV-1042");
  assert.equal(d.paid, null);
});

test("paid and void invoices say so; payment note kept", () => {
  const base = { number: "INV-1", kind: "final", lines: [], subtotal: 0, tax_rate: 0, total: 0, due_date: null, notes: null, sent_at: null, created_at: "2026-12-01T00:00:00Z" };
  assert.equal(clientDoc({ ...base, status: "paid", paid_at: "2026-12-20T15:00:00Z", paid_note: "ACH 12/20" }, { event: "e", show: "S", from: "A", to: "B" }).paid, "2026-12-20 · ACH 12/20");
  assert.equal(clientDoc({ ...base, status: "void", paid_at: null, paid_note: null }, { event: "e", show: "S", from: "A", to: "B" }).statusLabel, "Void");
});

test("labor and crew documents: minimum-hours note, no tax line, back to the right place", () => {
  const l = laborDoc({ number: "LI-7", lines: [{ label: "A2 · Sat", qty: 5, rate: 60, amount: 300, hours: 3.5 }], total: 300, notes: null, due_date: "2027-01-30",
    status: "sent", created_at: "2026-12-31T12:00:00Z", paid_note: null }, { show: "Expo", from: "Crew Co", to: "Acme Production", sender: false });
  assert.equal(l.lines[0].note, "3.5 worked, 5 billed (minimum)");
  assert.equal(l.back, "/billing#labor-to-pay");
  assert.equal(laborDoc({ ...l, lines: [], number: "LI-8", total: 0, notes: null, due_date: null, status: "sent", created_at: null, paid_note: null }, { show: "X", from: "a", to: "b", sender: true }).back, "/billing#labor-sent");
  const c = crewDoc({ number: "CI-3", lines: [{ label: "Load-in", qty: 8, rate: 40 }], total: 320, notes: null, status: "sent", created_at: "2026-12-31T12:00:00Z", paid_at: null, paid_note: null },
    { from: "Sam Tech", to: "Crew Co", own: true });
  assert.equal(c.lines[0].amount, 320);
  assert.equal(c.due, null);
  assert.equal(c.back, "/invoices#sent");
  assert.equal(crewDoc({ ...c, number: "CI-4", lines: [], total: 0, notes: null, status: "paid", created_at: null, paid_at: null, paid_note: null }, { from: "x", to: "y", own: false }).back, "/billing#crew-invoices");
});

test("file names are safe; odd line data can't break the document", () => {
  assert.equal(fileName('INV-1/"x"<y>'), "Invoice INV-1xy");
  assert.deepEqual(docLines("nope"), []);
  assert.deepEqual(docLines([{ label: "x", qty: "abc", rate: null }]), [{ label: "x", qty: 0, rate: 0, amount: 0, note: undefined }]);
});

test("access: same rules as where each invoice is shown today; everything else is a 404", () => {
  assert.match(page, /if \(!\(KINDS as readonly string\[\]\)\.includes\(kind\) \|\| !UUID\.test\(id\)\) notFound\(\);/);
  assert.match(page, /const s = await requireUser\(\);/);
  // Client invoices: show role, then client-finance access (in-house technicians fail closed).
  const client = page.slice(page.indexOf('if (kind === "client")'), page.indexOf('if (kind === "labor")'));
  assert.match(client, /if \(role !== "planner" && role !== "production"\) notFound\(\);/);
  assert.match(client, /const access = await clientFinanceAccess\(sb, inv\.event_id, role, ev\.production_org\);\s*if \(!access\.read\) notFound\(\);/);
  // Labor invoices: office only; crew invoices: their own sender, or the office.
  assert.match(page, /if \(kind === "labor"\) \{\s*await denyInhouseTech\(s\);/);
  assert.match(page, /const own = inv\.user_id === s\.user\.id;\s*if \(!own\) await denyInhouseTech\(s\);/);
  // Rows come through row security (the signed-in user's client), never a service key.
  assert.doesNotMatch(page, /service_role|SERVICE_ROLE|createAdmin/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
});

test("Download PDF: links from every invoice view; print output is clean black on white", () => {
  for (const [f, kind] of [["src/app/events/[id]/money/page.tsx", "client"], ["src/app/billing/LaborInvoice.tsx", "labor"], ["src/app/invoices/CrewInvoice.tsx", "crew"]])
    assert.match(readFileSync(f, "utf8"), new RegExp(`href=\\{\`/invoices/print/${kind}/\\$\\{(i|inv)\\.id\\}\`\\} data-testid="invoice-pdf">Download PDF<`), f);
  assert.match(readFileSync("src/app/invoices/print/[kind]/[id]/PrintButton.tsx", "utf8"), /onClick=\{\(\) => window\.print\(\)\} data-testid="download-pdf">Download PDF</);
  const css = readFileSync("src/app/invoices/print/[kind]/[id]/invoice-print.css", "utf8");
  assert.match(css, /@media print \{[\s\S]*\.no-print, \.tmenu, \.mnav, \.side, header\.app-head \{ display: none !important; \}/);
  assert.match(css, /\.ip-doc \{[^}]*background: #fff; color: #111;/);
});
