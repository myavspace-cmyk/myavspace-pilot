import type { SupabaseClient } from "@supabase/supabase-js";
import { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import { featureOn } from "@/lib/flags";
import { revisionDiff } from "@/lib/change-reconcile";
import { addChangePosition, proposeChange, requestChange, respondChange } from "./actions";

type CR = { id: string; title: string; details: string | null; status: string; created_at: string; decision_note: string | null };
type Rev = { id: string; change_id: string; rev_no: number; lines: { label: string; qty: number; rate: number }[]; subtotal: number; tax_rate: number; total: number; crew_need: string | null; impact: string | null; created_at: string };
type Pos = { id: string; position: string; work_date: string; call_time: string; status: string; change_id: string | null };
const LABEL: Record<string, string> = { requested: "waiting on production", proposed: "waiting on planner", approved: "approved", declined: "declined", revisions: "revisions asked" };
const TONE: Record<string, string> = { requested: "sent", proposed: "sent", approved: "approved", declined: "declined", revisions: "sent" };

export async function changeTotals(sb: SupabaseClient, id: string) {
  const { data: crs } = await sb.from("change_requests").select("id, status").eq("event_id", id).eq("status", "approved");
  if (!crs?.length) return { approved: 0, count: 0 };
  const { data: revs } = await sb.from("change_revisions").select("change_id, rev_no, total").in("change_id", crs.map((c) => c.id));
  const latest = new Map<string, { rev_no: number; total: number }>();
  for (const r of revs ?? []) { const cur = latest.get(r.change_id); if (!cur || r.rev_no > cur.rev_no) latest.set(r.change_id, r); }
  return { approved: [...latest.values()].reduce((a, r) => a + Number(r.total), 0), count: crs.length };
}

export default async function Changes({ id, sb, role, approved, startDate, endDate, positions }: { id: string; sb: SupabaseClient; role: string; approved: boolean; startDate: string; endDate: string; positions: Pos[] }) {
  if (role !== "planner" && role !== "production" && role !== "production-readonly") return null;
  if (role === "production-readonly") role = "viewer";   // an authorized in-house tech: sees prices, no forms, no internal notes
  const { data: crData, error: crErr } = await sb.from("change_requests").select("id, title, details, status, created_at, decision_note").eq("event_id", id).order("created_at", { ascending: false });
  const crs = (crData ?? []) as CR[];
  const { data: revData, error: revErr } = crs.length ? await sb.from("change_revisions").select("id, change_id, rev_no, lines, subtotal, tax_rate, total, crew_need, impact, created_at").eq("event_id", id).order("rev_no", { ascending: false }) : { data: [], error: null };
  const revs = (revData ?? []) as Rev[];
  const { data: noteData } = role === "production" && revs.length ? await sb.from("change_notes").select("revision_id, note").eq("event_id", id) : { data: [] };
  const notes = new Map(((noteData ?? []) as { revision_id: string; note: string }[]).map((n) => [n.revision_id, n.note]));

  // A failed read must never look like "No change requests yet" or a revision without its price.
  if (crErr || revErr) return (
    <section className="box" data-testid="changes-box"><div className="bh"><h2>Change requests</h2></div>
      <div className="flash err small" role="alert" data-testid="changes-error">Couldn&apos;t load change requests. Refresh the page to try again.</div></section>);
  return (
    <section className="box" data-testid="changes-box">
      <div className="bh"><h2>Change requests</h2></div>
      {!approved ? <p className="small mut">Change requests open after the quote is approved.</p> : role === "planner" && (
        <details style={{ marginBottom: 10 }}>
          <summary className="btn sm" data-testid="new-change">Request a change</summary>
          <form action={requestChange} className="form" style={{ marginTop: 8 }}>
            <input type="hidden" name="event" value={id} />
            <label className="f">What do you want to change?<input name="title" required maxLength={200} placeholder="e.g. Add a breakout room on day two" data-testid="change-title" /></label>
            <label className="f">Details<textarea name="details" rows={3} placeholder="Rooms, times, headcount, gear" data-testid="change-details" /></label>
            <button className="btn pri" data-testid="send-change-request">Send to production</button>
            <p className="small mut">Your approved quote stays as it is. Approved changes are added on top.</p>
          </form>
        </details>
      )}
      {crs.length === 0 ? (approved && <div className="empty">No change requests yet.</div>) : crs.map((c) => {
        const mine = revs.filter((r) => r.change_id === c.id);
        const r = mine[0];
        const pos = positions.filter((p) => p.change_id === c.id);
        return (
          <div key={c.id} className="box flat" style={{ marginBottom: 10 }} data-testid="change-row">
            <div className="hrow"><b>{c.title}</b><Chip s={TONE[c.status]} label={LABEL[c.status]} testid="change-status" /></div>
            {c.details && <p className="small" style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{c.details}</p>}
            {c.decision_note && c.status === "revisions" && <p className="flash err small" style={{ marginTop: 6 }}>Planner asked: {c.decision_note}</p>}
            {r && (
              <div style={{ marginTop: 8 }} data-testid="revision">
                {featureOn("change_reconciliation") && mine[1] && (() => {
                  // What changed since the previous revision (ships disabled: change_reconciliation).
                  const d = revisionDiff(mine[1], r);
                  return (<details className="small" style={{ marginBottom: 6 }} data-testid="revision-diff">
                    <summary>Changes from revision {mine[1].rev_no}: {d.totalDelta === 0 ? "same total" : `${d.totalDelta > 0 ? "+" : "−"}${money(Math.abs(d.totalDelta))}`}</summary>
                    {d.lines.length === 0 ? <p className="mut" style={{ margin: "4px 0" }}>No line changes (tax, crew need or impact may differ).</p> : (
                      <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{d.lines.map((l, i) => <li key={i} data-kind={l.kind}>
                        {l.kind === "added" ? `Added: ${l.label} (${l.after!.qty} × ${money(l.after!.rate)})`
                          : l.kind === "removed" ? `Removed: ${l.label}` : `Changed: ${l.label} ${l.before!.qty} × ${money(l.before!.rate)} → ${l.after!.qty} × ${money(l.after!.rate)}`}
                        {" "}({l.amountDelta >= 0 ? "+" : "−"}{money(Math.abs(l.amountDelta))})</li>)}</ul>)}
                  </details>);
                })()}
                <div className="small mut">Revision {r.rev_no}{mine.length > 1 ? ` (replaces revision ${r.rev_no - 1})` : ""} · {fmtDate(r.created_at.slice(0, 10))}</div>
                <table className="stack" style={{ marginTop: 4 }}><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
                  <tbody>{r.lines.map((l, i) => <tr key={i}><td data-l="Item">{l.label}</td><td data-l="Qty" className="num">{l.qty}</td><td data-l="Price" className="num">{money(l.rate)}</td><td data-l="Amount" className="num">{money(l.qty * l.rate)}</td></tr>)}</tbody></table>
                <div className="kv small" style={{ marginTop: 6 }}>
                  <span className="mut">Subtotal</span><span>{money(r.subtotal)}</span>
                  <span className="mut">Tax ({Number(r.tax_rate)}%)</span><span>{money(Number(r.total) - Number(r.subtotal))}</span>
                  <span className="mut">Change total</span><b data-testid="change-total">{money(r.total)}</b>
                  {r.crew_need && <><span className="mut">Crew need</span><span>{r.crew_need}</span></>}
                  {r.impact && <><span className="mut">Schedule / gear impact</span><span>{r.impact}</span></>}
                  {role === "production" && notes.get(r.id) && <><span className="mut">Internal note</span><span data-testid="internal-note">{notes.get(r.id)} <span className="small mut">(production only)</span></span></>}
                </div>
              </div>
            )}
            {role === "planner" && c.status === "proposed" && r && (
              <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
                <form action={respondChange}><input type="hidden" name="event" value={id} /><input type="hidden" name="change" value={c.id} /><input type="hidden" name="rev" value={r.rev_no} /><input type="hidden" name="act" value="approve" /><button className="btn ok sm" data-testid="approve-change">Approve revision {r.rev_no}</button></form>
                <form action={respondChange}><input type="hidden" name="event" value={id} /><input type="hidden" name="change" value={c.id} /><input type="hidden" name="rev" value={r.rev_no} /><input type="hidden" name="act" value="decline" /><button className="btn sm" data-testid="decline-change">Decline</button></form>
                <details><summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="revise-toggle">Ask for revisions</summary>
                  <form action={respondChange} className="inl"><input type="hidden" name="event" value={id} /><input type="hidden" name="change" value={c.id} /><input type="hidden" name="rev" value={r.rev_no} /><input type="hidden" name="act" value="revise" />
                    <label className="f">What should change?<input name="note" required data-testid="revise-note" /></label><button className="btn sm" data-testid="send-revise">Send</button></form></details>
              </div>
            )}
            {role === "production" && (c.status === "requested" || c.status === "revisions" || c.status === "proposed") && (
              <details style={{ marginTop: 8 }} open={c.status !== "proposed"}>
                <summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="prepare-toggle">{c.status === "proposed" ? "Send a new revision" : "Prepare revision"}</summary>
                <form action={proposeChange} className="form" style={{ marginTop: 6 }}>
                  <input type="hidden" name="event" value={id} /><input type="hidden" name="change" value={c.id} />
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="inl" style={{ marginTop: 0 }}>
                      <label className="f">Item<input name={`label_${i}`} required={i === 0} defaultValue={r?.lines[i]?.label} data-testid={`line-label-${i}`} /></label>
                      <label className="f short">Qty<input name={`qty_${i}`} type="number" min="0" step="0.5" defaultValue={r?.lines[i]?.qty} data-testid={`line-qty-${i}`} /></label>
                      <label className="f short">Price $<input name={`rate_${i}`} type="number" min="0" step="0.01" defaultValue={r?.lines[i]?.rate} data-testid={`line-rate-${i}`} /></label>
                    </div>
                  ))}
                  <div className="inl" style={{ marginTop: 0 }}>
                    <label className="f short">Tax %<input name="tax" type="number" min="0" max="25" step="0.001" defaultValue={r ? Number(r.tax_rate) : 0} data-testid="tax-rate" /></label>
                    <label className="f">Crew need<input name="crew_need" defaultValue={r?.crew_need ?? ""} placeholder="e.g. 1 V1 Video Engineer, 10 h" data-testid="crew-need" /></label>
                  </div>
                  <label className="f">Schedule / gear impact<input name="impact" defaultValue={r?.impact ?? ""} placeholder="e.g. Extra projector package, earlier load-in" /></label>
                  <label className="f">Internal note (production only)<input name="note" placeholder="Not shown to the planner" data-testid="internal-note-input" /></label>
                  <button className="btn pri" data-testid="send-revision">Send revision to planner</button>
                </form>
              </details>
            )}
            {c.status === "approved" && (
              <div style={{ marginTop: 8 }}>
                {pos.length > 0 && <div className="list">{pos.map((p) => (
                  <div key={p.id} className="hrow small" data-testid="change-position"><span>{p.position} · {fmtDate(p.work_date)} · {fmtTime(p.call_time)}</span><span className={`chip ${p.status === "filled" ? "green" : "amber"}`}>{p.status === "filled" ? "Crew confirmed" : "Approved · Crew pending"}</span></div>
                ))}</div>}
                {role === "production" && (
                  <details style={{ marginTop: 6 }}>
                    <summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="change-add-position">Send staffing request for this change</summary>
                    <form action={addChangePosition} className="inl">
                      <input type="hidden" name="event" value={id} /><input type="hidden" name="change" value={c.id} />
                      <label className="f">Position<input name="position" required defaultValue="" placeholder="e.g. V1 Video Engineer" data-testid="change-position-name" /></label>
                      <label className="f">Date<input name="date" type="date" required min={startDate} max={endDate} defaultValue={startDate} /></label>
                      <label className="f short">Call<input name="call" type="time" required defaultValue="07:00" /></label>
                      <label className="f short">Hours<input name="hours" type="number" min="1" max="24" defaultValue="10" /></label>
                      <button className="btn sm pri" data-testid="change-position-add">Add position</button>
                    </form>
                  </details>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
