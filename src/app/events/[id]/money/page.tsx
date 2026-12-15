import Link from "next/link";
import { featureOn } from "@/lib/flags";
import { hoursReconciliation, productionCosts, laborInvoiceComparison, type LaborInvIn } from "@/lib/change-reconcile";
import { notFound } from "next/navigation";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { clientFinanceAccess } from "@/lib/finance-access";
import { answerQuote, invoiceStatus, saveInvoice, saveQuote } from "./actions";

type Line = { label: string; qty: number; rate: number };
type Quote = { id: string; number: string; title: string; amount: number; status: string; rev: number; lines: Line[]; subtotal: number | null; tax_rate: number; valid_until: string | null; notes: string | null; change_note: string | null; approved_rev: number | null };
type Inv = { id: string; number: string; kind: string; lines: Line[]; subtotal: number; tax_rate: number; total: number; due_date: string | null; notes: string | null; status: string; sent_at: string | null; paid_at: string | null; paid_note: string | null };
const QLABEL: Record<string, string> = { draft: "draft", sent: "waiting on planner", changes: "changes requested", approved: "approved", declined: "declined" };
const QTONE: Record<string, string> = { draft: "draft", sent: "sent", changes: "declined", approved: "approved", declined: "declined" };

function Lines({ lines, sub, tax, total }: { lines: Line[]; sub: number; tax: number; total: number }) {
  return (<>
    <table className="stack" style={{ marginTop: 6 }}><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
      <tbody>{lines.map((l, i) => <tr key={i}><td data-l="Item">{l.label}</td><td data-l="Qty" className="num">{l.qty}</td><td data-l="Price" className="num">{money(l.rate)}</td><td data-l="Amount" className="num">{money(l.qty * l.rate)}</td></tr>)}</tbody></table>
    <div className="kv small" style={{ marginTop: 6 }}><span className="mut">Subtotal</span><span>{money(sub)}</span><span className="mut">Tax ({Number(tax)}%)</span><span>{money(total - sub)}</span><span className="mut">Total</span><b data-testid="doc-total">{money(total)}</b></div>
  </>);
}
function LineInputs({ lines, n = 6 }: { lines: Line[]; n?: number }) {
  return (<>{Array.from({ length: n }, (_, i) => (
    <div key={i} className="inl" style={{ marginTop: 0 }}>
      <label className="f">Item<input name={`label_${i}`} required={i === 0} defaultValue={lines[i]?.label} data-testid={`label-${i}`} /></label>
      <label className="f short">Qty<input name={`qty_${i}`} type="number" min="0" step="0.5" defaultValue={lines[i]?.qty} data-testid={`qty-${i}`} /></label>
      <label className="f short">Price $<input name={`rate_${i}`} type="number" step="0.01" defaultValue={lines[i]?.rate} data-testid={`rate-${i}`} /></label>
    </div>))}</>);
}

export default async function MoneyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser(); const sb = s.supabase;
  const { data: role } = await sb.rpc("event_role", { p_event: id });
  if (role !== "planner" && role !== "production") notFound();
  // Client financials: in-house technicians get a 404 here (direct URLs included) unless an admin authorized them, and
  // then read-only. Fails closed.
  const { data: evOrg } = await sb.from("events").select("production_org").eq("id", id).maybeSingle();
  if (!evOrg) notFound();
  const access = await clientFinanceAccess(sb, id, role, (evOrg as { production_org: string }).production_org);
  if (!access.read) notFound();
  const [{ data: ev }, { data: qs }, { data: invs }, { data: sum }, { data: revs }, { data: chg }] = await Promise.all([
    sb.from("events").select("name, start_date, end_date, production_org").eq("id", id).maybeSingle(),
    sb.from("quotes").select("id, number, title, amount, status, rev, lines, subtotal, tax_rate, valid_until, notes, change_note, approved_rev").eq("event_id", id).order("created_at"),
    sb.from("invoices").select("id, number, kind, lines, subtotal, tax_rate, total, due_date, notes, status, sent_at, paid_at, paid_note").eq("event_id", id).order("created_at"),
    sb.rpc("event_money", { p_event: id }),
    sb.from("quote_revisions").select("quote_id, rev, amount, created_at").eq("event_id", id).order("rev", { ascending: false }),
    sb.from("change_requests").select("id, title, status").eq("event_id", id).eq("status", "approved"),
  ]);
  if (!ev) notFound();
  const quotes = (qs ?? []) as Quote[]; const invoices = (invs ?? []) as Inv[];
  const m = ((sum ?? []) as { quote_total: number; changes_total: number; revised_total: number; invoiced: number; paid: number; balance: number }[])[0];
  const approvedQ = quotes.find((q) => q.status === "approved");
  const prod = role === "production" && access.write;   // forms and production-only panels need write access
  // #61 panels below need write access too (so never an in-house tech, authorized or not).
  // Crew-hours reconciliation for production (ships disabled: change_reconciliation). Reads only what production can
  // already read (RLS: manages_offer for call changes and hours). Any failed read shows an error, never zeros.
  const reconOn = prod && featureOn("change_reconciliation");
  const [rq, ro, rw, rc] = reconOn ? await Promise.all([
    sb.from("staffing_requests").select("id, hours, change_id").eq("event_id", id),
    sb.from("offers").select("id, request_id, status, hours, confirmed_hours").eq("event_id", id),
    sb.from("worked_hours").select("offer_id, hours, status").eq("event_id", id),
    sb.from("change_requests").select("id").eq("event_id", id).eq("status", "approved"),
  ]) : [null, null, null, null];
  const reconErr = reconOn && !!(rq?.error || ro?.error || rw?.error || rc?.error);
  const recon = reconOn && !reconErr ? hoursReconciliation({ reqs: (rq?.data ?? []) as { id: string; hours: number; change_id: string | null }[],
    offers: (ro?.data ?? []) as { id: string; request_id: string; status: string; hours: number | null; confirmed_hours: number | null }[],
    worked: (rw?.data ?? []) as { offer_id: string; hours: number | null; status: string }[],
    approvedChanges: new Set(((rc?.data ?? []) as { id: string }[]).map((c) => c.id)) }) : null;
  // Ledgers 2 and 3 (production costs, labor-invoice comparison): only for production admins and labor coordinators,
  // the people RLS lets read both rentals and labor invoices. Others see no partial figures. Planners never see them.
  const { data: coord } = reconOn && !reconErr && ev?.production_org ? await sb.rpc("is_labor_coordinator", { p_org: ev.production_org }) : { data: false };
  const [rr, rl] = coord ? await Promise.all([
    sb.from("rental_requests").select("id, rental_offers(status, quote_total)").eq("event_id", id).eq("renter_org", ev!.production_org),
    sb.from("labor_invoices").select("id, number, status, total, lines").eq("event_id", id).eq("production_org", ev!.production_org),
  ]) : [null, null];
  const costErr = !!coord && !!(rr?.error || rl?.error);
  const laborInv = (rl?.data ?? []) as unknown as LaborInvIn[];
  const costs = coord && !costErr ? productionCosts({ rentals: ((rr?.data ?? []) as { rental_offers: { status: string; quote_total: number | null }[] }[]).flatMap((r) => r.rental_offers ?? []),
    laborInvoices: laborInv }) : null;
  const labCmp = coord && !costErr ? laborInvoiceComparison({ reqs: (rq?.data ?? []) as { id: string; hours: number; change_id: string | null }[],
    offers: (ro?.data ?? []) as { id: string; request_id: string; status: string; hours: number | null; confirmed_hours: number | null }[],
    worked: (rw?.data ?? []) as { offer_id: string; hours: number | null; status: string }[],
    approvedChanges: new Set(((rc?.data ?? []) as { id: string }[]).map((c) => c.id)) }, laborInv) : null;
  // Suggested final-invoice lines: approved quote + approved changes - already invoiced.
  const { data: chRevs } = (chg ?? []).length ? await sb.from("change_revisions").select("change_id, rev_no, total").in("change_id", (chg ?? []).map((c) => c.id)) : { data: [] };
  const chTotal = (cid: string) => ((chRevs ?? []) as { change_id: string; rev_no: number; total: number }[]).filter((r) => r.change_id === cid).sort((a, b) => b.rev_no - a.rev_no)[0]?.total;
  const suggested: Line[] = approvedQ ? [
    { label: `Approved quote ${approvedQ.number} rev ${approvedQ.approved_rev ?? approvedQ.rev}`, qty: 1, rate: Number(approvedQ.amount) },
    ...(chg ?? []).map((c) => ({ label: `Approved change: ${c.title}`, qty: 1, rate: Number(chTotal(c.id) ?? 0) })),
    ...(m && Number(m.invoiced) > 0 ? [{ label: "Less amounts already invoiced", qty: 1, rate: -Number(m.invoiced) }] : []),
  ] : [];

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Quote & invoices">
      <div className="head"><div><Link href={`/events/${id}`} className="small mut">← {ev.name}</Link><h1 style={{ marginTop: 6 }}>Quote &amp; invoices</h1><p className="sub">{fmtDate(ev.start_date)}{ev.end_date !== ev.start_date ? ` – ${fmtDate(ev.end_date)}` : ""}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="sim-note" style={{ marginBottom: 14 }}>Live billing is off. No cards are charged and no money moves through the app. &quot;Paid&quot; only records a payment made outside the app.</div>
      {m && (
        <div className="cards" style={{ marginBottom: 14 }} data-testid="money-summary">
          <div className="stat"><div className="small mut">Approved quote</div><b>{money(m.quote_total)}</b></div>
          <div className="stat"><div className="small mut">Approved changes</div><b>{money(m.changes_total)}</b></div>
          <div className="stat"><div className="small mut">Revised total</div><b data-testid="sum-revised">{money(m.revised_total)}</b></div>
          <div className="stat"><div className="small mut">Invoiced</div><b data-testid="sum-invoiced">{money(m.invoiced)}</b></div>
          <div className="stat"><div className="small mut">Recorded paid</div><b data-testid="sum-paid">{money(m.paid)}</b></div>
          <div className="stat"><div className="small mut">Balance</div><b data-testid="sum-balance">{money(m.balance)}</b></div>
        </div>
      )}
      {reconErr && <div className="flash err small" role="alert" data-testid="recon-error">Crew-hours check couldn&apos;t load. Refresh the page to try again.</div>}
      {recon && recon.bookedCrew > 0 && (
        <section className="box sec" data-testid="hours-recon" aria-labelledby="recon-h">
          <div className="bh"><h2 id="recon-h">Crew hours vs billing</h2><span className="small mut">Production only · nothing is priced automatically</span></div>
          <div className="kv small">
            <span className="mut">Booked crew</span><span>{recon.bookedCrew}</span>
            <span className="mut">Client-approved billable hours</span><span data-testid="recon-client">{recon.clientApproved} h{recon.coveredByChanges > 0 ? ` (incl. ${recon.coveredByChanges} h from approved change orders)` : ""}</span>
            <span className="mut">Hours booked now</span><span>{recon.booked} h</span>
            <span className="mut">Worked hours approved by the crew&apos;s company</span><span data-testid="recon-worked">{recon.workedApproved} h{recon.workedPending > 0 ? ` · ${recon.workedPending} h waiting for review` : ""}{recon.workedReturned > 0 ? ` · ${recon.workedReturned} h sent back for correction` : ""}</span>
          </div>
          <p className="small mut" style={{ margin: "6px 0 0" }}>Worked hours approved by the crew&apos;s company are the basis for crew pay. They are not client approval: only the quote and approved change orders are.</p>
          {(recon.callChangeExtra > 0 || recon.beyondBooked > 0 || recon.missing > 0) && <ul className="flash err small" role="status" data-testid="recon-flags" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {recon.callChangeExtra > 0 && <li data-testid="recon-callchange">{recon.callChangeExtra} h added by call changes have not been approved by the client. They can be billed to the client only after the planner approves a change order for them.</li>}
            {recon.beyondBooked > 0 && <li data-testid="recon-beyond">{recon.beyondBooked} h of worked hours go beyond what was booked. Not client-approved.</li>}
            {recon.missing > 0 && <li data-testid="recon-missing">{recon.missing} booking{recon.missing === 1 ? "" : "s"} couldn&apos;t be matched to a position and {recon.missing === 1 ? "is" : "are"} left out of these totals.</li>}
          </ul>}
        </section>)}
      {costErr && <div className="flash err small" role="alert" data-testid="costs-error">Production costs couldn&apos;t load. Refresh the page to try again.</div>}
      {costs && (
        <section className="box sec" data-testid="prod-costs" aria-labelledby="costs-h">
          <div className="bh"><h2 id="costs-h">Production costs</h2><span className="small mut">Admins and labor coordinators only · never shown to the client</span></div>
          <div className="kv small">
            <span className="mut">Booked rentals</span><span data-testid="costs-rentals">{money(costs.rentals)}{costs.rentalsBooked ? ` · ${costs.rentalsBooked} booked` : " · none"}{costs.rentalsUnpriced > 0 ? ` · ${costs.rentalsUnpriced} without a price` : ""}</span>
            <span className="mut">Labor invoices received</span><span data-testid="costs-labor">{costs.labor == null ? "Not visible to you" : `${money(costs.labor)}${costs.laborOpen ? ` · ${money(costs.laborOpen)} unpaid` : ""}`}</span>
            <span className="mut">Known costs</span><b data-testid="costs-known">{money(costs.known)}{costs.complete ? "" : " so far"}</b>
          </div>
          {m && <p className="small mut" style={{ margin: "6px 0 0" }} data-testid="costs-vs-revenue">Against {money(m.revised_total)} client-approved ({money(m.invoiced)} invoiced). Rentals without a price aren&apos;t counted; crew you employ directly isn&apos;t included.</p>}
          {labCmp && labCmp.shifts > 0 && (labCmp.beyondClient > 0 || labCmp.notApprovedNow.length > 0 || labCmp.changedSince.length > 0 || labCmp.duplicate.length > 0 || labCmp.unknownShift.length > 0 || labCmp.minimumHours > 0) &&
            <ul className="flash err small" role="status" data-testid="labor-cmp" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
              {labCmp.beyondClient > 0 && <li data-testid="labor-cmp-beyond">{labCmp.beyondClient} h billed by labor companies go beyond the hours the client approved for those positions. Recover them only through an approved change order.</li>}
              {labCmp.minimumHours > 0 && <li data-testid="labor-cmp-minimum">{labCmp.minimumHours} h billed as minimum call above the hours worked.</li>}
              {labCmp.changedSince.length > 0 && <li data-testid="labor-cmp-changed">Worked hours changed after billing on {labCmp.changedSince.join(", ")}. Ask the labor company to correct the invoice.</li>}
              {labCmp.notApprovedNow.length > 0 && <li data-testid="labor-cmp-unapproved">{labCmp.notApprovedNow.join(", ")} bill{labCmp.notApprovedNow.length === 1 ? "s" : ""} shifts whose worked hours aren&apos;t approved now.</li>}
              {labCmp.duplicate.length > 0 && <li data-testid="labor-cmp-duplicate">The same shift is billed twice: {labCmp.duplicate.join("; ")}.</li>}
              {labCmp.unknownShift.length > 0 && <li data-testid="labor-cmp-unknown">{labCmp.unknownShift.join(", ")} include shifts that couldn&apos;t be matched to a booking.</li>}
            </ul>}
        </section>)}
      <div className="grid g2">
        <section className="box" style={{ alignSelf: "start" }}>
          <div className="bh"><h2>Quotes</h2></div>
          {quotes.length === 0 && <div className="empty">{prod ? "No quote yet. Build one below." : "Production hasn't sent a quote yet."}</div>}
          {quotes.map((q) => (
            <div key={q.id} className="box flat" style={{ marginBottom: 10 }} data-testid="quote-card">
              <div className="hrow"><span><b>{q.number}</b> · {q.title} <span className="small mut">rev {q.rev}</span></span><Chip s={QTONE[q.status]} label={QLABEL[q.status]} testid="quote-card-status" /></div>
              {q.lines.length > 0 ? <Lines lines={q.lines} sub={Number(q.subtotal ?? q.amount)} tax={q.tax_rate} total={Number(q.amount)} /> : <p className="small" style={{ marginTop: 6 }}>Total <b>{money(q.amount)}</b></p>}
              {(q.valid_until || q.notes) && <p className="small mut" style={{ marginTop: 6 }}>{q.valid_until ? `Valid until ${fmtDate(q.valid_until)}. ` : ""}{q.notes}</p>}
              {q.status === "changes" && q.change_note && <p className="flash err small" style={{ marginTop: 6 }} data-testid="quote-change-note">Planner asked: {q.change_note}</p>}
              {(revs ?? []).filter((r) => r.quote_id === q.id).length > 1 && <p className="small mut" style={{ marginTop: 4 }} data-testid="quote-history">History: {(revs ?? []).filter((r) => r.quote_id === q.id).map((r) => `rev ${r.rev} ${money(r.amount)}`).join(" · ")}</p>}
              {role === "planner" && q.status === "sent" && (
                <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
                  <form action={answerQuote}><input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} /><input type="hidden" name="rev" value={q.rev} /><input type="hidden" name="act" value="approve" /><button className="btn pri sm" data-testid="approve-quote-rev">Approve rev {q.rev}</button></form>
                  <details><summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="quote-changes-toggle">Request changes</summary>
                    <form action={answerQuote} className="inl"><input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} /><input type="hidden" name="rev" value={q.rev} /><input type="hidden" name="act" value="changes" />
                      <label className="f">What should change?<input name="note" required data-testid="quote-changes-note" /></label><button className="btn sm" data-testid="quote-changes-send">Send</button></form></details>
                </div>
              )}
              {prod && ["draft", "sent", "changes"].includes(q.status) && (
                <details style={{ marginTop: 8 }} open={q.status !== "sent"}>
                  <summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="edit-quote">{q.status === "draft" ? "Edit draft" : "Revise quote"}</summary>
                  <form action={saveQuote} className="form" style={{ marginTop: 6 }}>
                    <input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} />
                    <label className="f">Title<input name="title" required defaultValue={q.title} /></label>
                    <LineInputs lines={q.lines} />
                    <div className="inl" style={{ marginTop: 0 }}><label className="f short">Tax %<input name="tax" type="number" min="0" max="25" step="0.001" defaultValue={Number(q.tax_rate)} data-testid="q-tax" /></label><label className="f">Valid until<input name="valid" type="date" defaultValue={q.valid_until ?? ""} /></label></div>
                    <label className="f">Notes for the planner<input name="notes" defaultValue={q.notes ?? ""} /></label>
                    <div className="row">{q.status === "draft" && <button className="btn" name="send" value="0" data-testid="q-save-draft">Save draft</button>}<button className="btn pri" name="send" value="1" data-testid="q-send">{q.status === "draft" ? "Send to planner" : `Send rev ${q.rev + 1}`}</button></div>
                  </form>
                </details>
              )}
            </div>
          ))}
          {prod && !approvedQ && (
            <details style={{ marginTop: 6 }} open={quotes.length === 0}>
              <summary className="btn sm" data-testid="new-quote">New quote</summary>
              <form action={saveQuote} className="form" style={{ marginTop: 8 }}>
                <input type="hidden" name="event" value={id} />
                <label className="f">Title<input name="title" required placeholder="e.g. AV production, general session" data-testid="q-title" /></label>
                <LineInputs lines={[]} />
                <div className="inl" style={{ marginTop: 0 }}><label className="f short">Tax %<input name="tax" type="number" min="0" max="25" step="0.001" defaultValue={0} data-testid="q-tax" /></label><label className="f">Valid until<input name="valid" type="date" /></label></div>
                <label className="f">Notes for the planner<input name="notes" /></label>
                <div className="row"><button className="btn" name="send" value="0" data-testid="q-save-draft">Save draft</button><button className="btn pri" name="send" value="1" data-testid="q-send">Send to planner</button></div>
              </form>
            </details>
          )}
          {approvedQ && <p className="note" style={{ marginTop: 8 }}>The approved quote is locked. Use a change request on the show page for extra work.</p>}
        </section>

        <section className="box" style={{ alignSelf: "start" }}>
          <div className="bh"><h2>Invoices</h2></div>
          {invoices.length === 0 && <div className="empty">{approvedQ ? "No invoices yet." : "Invoices open after the quote is approved."}</div>}
          {invoices.map((i) => (
            <div key={i.id} className="box flat" style={{ marginBottom: 10 }} data-testid="invoice-card">
              <div className="hrow"><span><b>{i.number}</b> · {i.kind} invoice{i.due_date ? <span className="small mut"> · due {fmtDate(i.due_date)}</span> : null}</span><Chip s={i.status === "paid" ? "approved" : i.status === "void" ? "declined" : i.status} label={i.status === "paid" ? "recorded paid" : i.status} testid="invoice-status" /></div>
              <Lines lines={i.lines} sub={Number(i.subtotal)} tax={i.tax_rate} total={Number(i.total)} />
              {i.notes && <p className="small mut" style={{ marginTop: 4 }}>{i.notes}</p>}
              {i.status === "paid" && <p className="small" style={{ marginTop: 4 }}>Recorded paid {i.paid_at ? fmtDate(i.paid_at.slice(0, 10)) : ""}{i.paid_note ? ` · ${i.paid_note}` : ""}</p>}
              {role === "planner" && i.status === "sent" && <p className="small mut" style={{ marginTop: 4 }}>Pay by your usual method. Online payment is off in the pilot.</p>}
              {prod && (i.status === "draft" || i.status === "sent") && (
                <div className="row" style={{ marginTop: 8, flexWrap: "wrap" }}>
                  {i.status === "draft" && <form action={saveInvoice}><input type="hidden" name="event" value={id} /><input type="hidden" name="invoice" value={i.id} /><input type="hidden" name="kind" value={i.kind} /><input type="hidden" name="tax" value={i.tax_rate} /><input type="hidden" name="due" value={i.due_date ?? ""} /><input type="hidden" name="notes" value={i.notes ?? ""} />{i.lines.map((l, k) => <span key={k}><input type="hidden" name={`label_${k}`} value={l.label} /><input type="hidden" name={`qty_${k}`} value={l.qty} /><input type="hidden" name={`rate_${k}`} value={l.rate} /></span>)}<input type="hidden" name="send" value="1" /><button className="btn pri sm" data-testid="invoice-send">Send to planner</button></form>}
                  {i.status === "sent" && (
                    <form action={invoiceStatus} className="inl" style={{ marginTop: 0 }}><input type="hidden" name="event" value={id} /><input type="hidden" name="invoice" value={i.id} /><input type="hidden" name="status" value="paid" />
                      <label className="f">Payment note<input name="note" placeholder="e.g. Check #1042" data-testid="paid-note" /></label><button className="btn ok sm" data-testid="mark-paid">Record as paid</button></form>
                  )}
                  <form action={invoiceStatus}><input type="hidden" name="event" value={id} /><input type="hidden" name="invoice" value={i.id} /><input type="hidden" name="status" value="void" /><button className="btn sm ghost" data-testid="invoice-void">Void</button></form>
                </div>
              )}
            </div>
          ))}
          {prod && approvedQ && (
            <details style={{ marginTop: 6 }}>
              <summary className="btn sm" data-testid="new-invoice">New invoice</summary>
              <form action={saveInvoice} className="form" style={{ marginTop: 8 }}>
                <input type="hidden" name="event" value={id} />
                <div className="inl" style={{ marginTop: 0 }}>
                  <label className="f short">Type<select name="kind" defaultValue="final" data-testid="inv-kind"><option value="deposit">Deposit</option><option value="progress">Progress</option><option value="final">Final</option></select></label>
                  <label className="f">Due date<input name="due" type="date" data-testid="inv-due" /></label>
                  <label className="f short">Tax %<input name="tax" type="number" min="0" max="25" step="0.001" defaultValue={0} data-testid="inv-tax" /></label>
                </div>
                <p className="small mut">Filled in with the approved quote, approved changes, and amounts already invoiced. Quote and change totals already include their tax. For a deposit, change the lines.</p>
                <LineInputs lines={suggested} n={8} />
                <label className="f">Notes<input name="notes" placeholder="Payment terms" /></label>
                <div className="row"><button className="btn" name="send" value="0" data-testid="inv-save-draft">Save draft</button><button className="btn pri" name="send" value="1" data-testid="inv-send">Send to planner</button></div>
              </form>
            </details>
          )}
        </section>
      </div>
    </Shell>
  );
}
