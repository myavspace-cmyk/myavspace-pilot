"use client";
// Free-form invoice lines: description, quantity, rate. The database re-checks every line and works out the totals;
// the running total here is only a preview.
import { useState } from "react";
const money = (x: number) => x.toLocaleString("en-US", { style: "currency", currency: "USD" });

export type Line = { label: string; qty: string; rate: string };
const blank = (): Line => ({ label: "", qty: "1", rate: "" });
const n = (s: string) => (Number.isFinite(Number(s)) ? Number(s) : 0);

export default function LinesEditor({ initial, tax: initialTax }: { initial: Line[]; tax: string }) {
  const [lines, setLines] = useState<Line[]>(initial.length ? initial : [blank()]);
  const [tax, setTax] = useState(initialTax);
  const set = (i: number, k: keyof Line, val: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  const sub = lines.reduce((a, l) => a + Math.round(n(l.qty) * n(l.rate) * 100) / 100, 0);
  const total = Math.round(sub * (1 + n(tax) / 100) * 100) / 100;
  return (
    <div data-testid="outside-lines">
      <input type="hidden" name="lines" value={JSON.stringify(lines.filter((l) => l.label.trim() || l.rate.trim()).map((l) => ({ label: l.label, qty: l.qty, rate: l.rate })))} />
      <table className="stack small oi-lines">
        <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Rate ($)</th><th className="num">Amount</th><th></th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i} data-testid="outside-line">
            <td data-l="Description"><input aria-label={`Line ${i + 1} description`} value={l.label} maxLength={200} placeholder="e.g. A1 audio, Sat 10 h" onChange={(e) => set(i, "label", e.target.value)} /></td>
            <td data-l="Qty" className="num"><input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.qty} onChange={(e) => set(i, "qty", e.target.value)} /></td>
            <td data-l="Rate" className="num"><input aria-label={`Line ${i + 1} rate`} inputMode="decimal" value={l.rate} placeholder="0.00" onChange={(e) => set(i, "rate", e.target.value)} /></td>
            <td data-l="Amount" className="num">{money(Math.round(n(l.qty) * n(l.rate) * 100) / 100)}</td>
            <td>{lines.length > 1 && <button type="button" className="linkbtn" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Remove line ${i + 1}`}>Remove</button>}</td>
          </tr>
        ))}</tbody>
      </table>
      {lines.length < 50 && <button type="button" className="btn sm" onClick={() => setLines((ls) => [...ls, blank()])} data-testid="outside-add-line">+ Add line</button>}
      <div className="inl" style={{ marginTop: 10, alignItems: "end" }}>
        <label className="f" style={{ maxWidth: 140 }}>Tax %<input name="tax" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="0" /></label>
        <div className="oi-total" data-testid="outside-total">Total <b>{money(total)}</b></div>
      </div>
    </div>
  );
}
