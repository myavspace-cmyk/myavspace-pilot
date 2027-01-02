"use client";
// The quote and invoice editor. Everything typed stays on screen if a save fails. Totals here are a preview; the
// database works out the saved ones.
import { useState, useTransition } from "react";
import { DEFAULT_FEE_LABEL, rowAmount, type ClientDoc, type DocCompany, type DocHead, type DocKind } from "@/lib/client-doc";
import { saveDoc } from "../actions";

type Row = { area: string; position: string; tech: string; call: string; qty: string; hrs: string; ot: string; rate: string };
type Day = { title: string; rows: Row[] };
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const blank = (): Row => ({ area: "", position: "", tech: "", call: "", qty: "1", hrs: "10", ot: "", rate: "" });
const n = (s: string) => (Number.isFinite(Number(s)) ? Number(s) : 0);
const str = (x: unknown) => (x == null || Number(x) === 0 ? "" : String(x));

export default function Editor({ id: startId, org, kind, doc, company, issued, due }: { id: string | null; org: string; kind: DocKind; doc: ClientDoc | null; company: DocCompany; issued: string; due: string }) {
  const [id, setId] = useState(startId);
  const [f, setF] = useState({ client_name: doc?.client_name ?? "", issued, due_date: due, fee_pct: str(doc ? doc.fee_pct : company.fee_pct), deposit_pct: str(doc ? doc.deposit_pct : company.deposit_pct),
    deposit_received: str(doc?.deposit_received), notes: doc?.notes ?? "", show_names: doc?.show_names ?? false });
  const [head, setHead] = useState<DocHead>(doc?.head ?? {});
  const [days, setDays] = useState<Day[]>(doc?.days.length ? doc.days.map((d) => ({ title: d.title, rows: d.rows.map((r) => ({ area: r.area, position: r.position, tech: r.tech, call: r.call, qty: String(r.qty), hrs: str(r.hrs), ot: str(r.ot), rate: String(r.rate) })) }))
    : [{ title: "", rows: [blank()] }]);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const put = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const day = (i: number, fn: (d: Day) => Day) => setDays((ds) => ds.map((d, j) => (j === i ? fn(d) : d)));
  const cell = (i: number, r: number, k: keyof Row, v: string) => day(i, (d) => ({ ...d, rows: d.rows.map((x, j) => (j === r ? { ...x, [k]: v } : x)) }));
  const daySum = (d: Day) => d.rows.reduce((a, r) => a + rowAmount(r), 0);
  const sub = days.reduce((a, d) => a + daySum(d), 0), fee = Math.round(sub * n(f.fee_pct)) / 100, total = sub + fee;
  const save = (finish: boolean) => start(async () => {
    setErr("");
    const r = await saveDoc(id, org, kind, { ...f, show_names: String(f.show_names), head, days }, finish);
    if (r?.err) { setErr(r.err); if (r.id) setId(r.id); }
  });
  const headField = (k: keyof DocHead, label: string, ph?: string) => <label className="f" key={k}>{label}<input value={head[k] ?? ""} maxLength={200} placeholder={ph} onChange={(e) => setHead((x) => ({ ...x, [k]: e.target.value }))} data-testid={`doc-${k}`} /></label>;
  const inp = (i: number, r: number, k: keyof Row, label: string, ph = "", numeric = false) => (
    <td data-l={label} className={`cq-${k}`}><input aria-label={`${label}, day ${i + 1} line ${r + 1}`} value={days[i].rows[r][k]} placeholder={ph} inputMode={numeric ? "decimal" : undefined} maxLength={120} onChange={(e) => cell(i, r, k, e.target.value)} data-testid={`row-${k}`} /></td>);
  return (
    <form className="cq-form" data-testid="doc-editor" onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <section className="box sec"><div className="bh"><h2>Client and event</h2></div>
        <div className="cq-grid">
          <label className="f">Client company<input required value={f.client_name} maxLength={120} onChange={(e) => put("client_name", e.target.value)} data-testid="doc-client" /></label>
          {headField("contact", "Attention", "Contact's name")}{headField("event", "Event or venue name")}{headField("venue", "Venue address")}{headField("dates", "Event dates", "e.g. December 6–8, 2026")}
          {headField("onsite", "On-site contact", "Name, phone, email")}{headField("job", "Job number")}{headField("coordinator", "Labor coordinator")}{kind === "invoice" && headField("labor_order", "Labor ordered by")}
          <label className="f">Issued<input type="date" required value={f.issued} onChange={(e) => put("issued", e.target.value)} /></label>
          {kind === "invoice" && <label className="f">Due<input type="date" value={f.due_date} onChange={(e) => put("due_date", e.target.value)} data-testid="doc-due" /></label>}
        </div></section>
      {days.map((d, i) => (
        <section className="box sec" key={i} data-testid="doc-day">
          <div className="cq-dayhead"><label className="f">Day {i + 1}<input value={d.title} maxLength={120} placeholder="e.g. Sunday, December 6 | Setup" onChange={(e) => day(i, (x) => ({ ...x, title: e.target.value }))} data-testid="day-title" /></label>
            <button type="button" className="btn sm" onClick={() => setDays((ds) => [...ds.slice(0, i + 1), { title: "", rows: d.rows.map((r) => ({ ...r })) }, ...ds.slice(i + 1)])}>Copy day</button>
            {days.length > 1 && <button type="button" className="btn sm ghost" onClick={() => setDays((ds) => ds.filter((_, j) => j !== i))} aria-label={`Remove day ${i + 1}`}>Remove day</button>}</div>
          <table className="stack small cq-rows"><thead><tr><th>Area</th><th>Position</th>{kind === "invoice" && <th>Technician</th>}<th>Call time</th><th>Qty</th><th>Hrs</th><th>OT</th><th>Rate each</th><th className="num">Total</th><th></th></tr></thead>
            <tbody>{d.rows.map((r, j) => (
              <tr key={j} data-testid="doc-row">{inp(i, j, "area", "Area", "GS")}{inp(i, j, "position", "Position", "e.g. Stagehand")}{kind === "invoice" && inp(i, j, "tech", "Technician", "Optional")}{inp(i, j, "call", "Call time", "TBD")}
                {inp(i, j, "qty", "Qty", "1", true)}{inp(i, j, "hrs", "Hrs", "10", true)}{inp(i, j, "ot", "OT", "0", true)}{inp(i, j, "rate", "Rate each", "0.00", true)}
                <td data-l="Total" className="num">{money(rowAmount(r))}</td>
                <td>{d.rows.length > 1 && <button type="button" className="linkbtn" aria-label={`Remove line ${j + 1}`} onClick={() => day(i, (x) => ({ ...x, rows: x.rows.filter((_, k) => k !== j) }))}>Remove</button>}</td></tr>))}</tbody></table>
          <div className="cq-dayfoot"><button type="button" className="btn sm" onClick={() => day(i, (x) => ({ ...x, rows: [...x.rows, blank()] }))} data-testid="add-row">+ Add position</button><span>Subtotal <b>{money(daySum(d))}</b></span></div>
        </section>))}
      <button type="button" className="btn" onClick={() => setDays((ds) => [...ds, { title: "", rows: [blank()] }])} data-testid="add-day">+ Add day</button>
      <p className="small mut">&quot;Rate each&quot; is the price per person for the whole call. OT is overtime hours per person, billed at 1.5 times the hourly rate.</p>
      <section className="box sec"><div className="bh"><h2>Totals</h2></div>
        <div className="cq-grid">
          <label className="f">{company.fee_label || DEFAULT_FEE_LABEL} %<input inputMode="decimal" value={f.fee_pct} placeholder="0" onChange={(e) => put("fee_pct", e.target.value)} data-testid="doc-fee" /></label>
          {kind === "quote" ? <label className="f">Deposit to book %<input inputMode="decimal" value={f.deposit_pct} placeholder="0" onChange={(e) => put("deposit_pct", e.target.value)} data-testid="doc-deposit" /></label>
            : <label className="f">Deposit received $<input inputMode="decimal" value={f.deposit_received} placeholder="0.00" onChange={(e) => put("deposit_received", e.target.value)} data-testid="doc-received" /></label>}
        </div>
        {kind === "invoice" && <label className="cq-check"><input type="checkbox" checked={f.show_names} onChange={(e) => put("show_names", e.target.checked)} data-testid="doc-names" /> Show technician names on the PDF (otherwise crew are grouped by position)</label>}
        <label className="f" style={{ marginTop: 10 }}>Notes for the client (optional)<textarea rows={3} maxLength={2000} value={f.notes} onChange={(e) => put("notes", e.target.value)} /></label>
        <dl className="cq-totals" data-testid="doc-totals"><dt>Labor subtotal</dt><dd>{money(sub)}</dd><dt>Fee</dt><dd>{money(fee)}</dd><dt>Total</dt><dd><b data-testid="doc-total">{money(total)}</b></dd>
          {kind === "invoice" && <><dt>Amount due</dt><dd><b>{money(total - n(f.deposit_received))}</b></dd></>}</dl></section>
      {err && <p className="flash err" role="alert" data-testid="doc-error">{err}</p>}
      <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn" disabled={busy} data-testid="doc-save">{busy ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn pri" disabled={busy} onClick={() => save(true)} data-testid="doc-finish">Finish and get PDF</button></div>
      <p className="small mut">Finishing locks the document. Nothing is emailed or charged; you send the PDF to your client.</p>
    </form>
  );
}
