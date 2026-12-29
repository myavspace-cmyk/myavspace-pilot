import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtDate, fmtTime } from "@/app/Shell";
import { assignLead, checkCrew, fixAttendance, uploadFile } from "./actions";
import { featureOn } from "@/lib/flags";
import { QueuedCheck } from "./CrewQueue";

type Scope = { work_date: string; scope_org: string; scope_name: string; scope_kind: string; lead_user: string | null; lead_name: string | null; can_assign: boolean; is_lead: boolean; crew: number };
type Line = { offer_id: string; crew_name: string; position: string; labor_name: string | null; call_time: string | null; hours: number; time_in: string | null; time_out: string | null; in_source: string | null; out_source: string | null; edited: boolean };
type SheetFile = { id: string; name: string; url?: string; sheet_date?: string | null; sheet_scope?: string | null };

const src = (s: string | null) => (s === "paper" ? "Paper sign-in sheet" : s === "correction" ? "Corrected" : "");

export default async function CheckIn({ id, sb, files, canUpload }: { id: string; sb: SupabaseClient; files: SheetFile[]; canUpload: boolean }) {
  const { data, error } = await sb.rpc("checkin_scopes", { p_event: id });
  const scopes = (error ? [] : (data ?? [])) as Scope[];
  if (scopes.length === 0) return null;
  // Job costing switch: lead taps queue on the phone and record the tap time, so no-signal venues still get real times.
  const queuedTaps = featureOn("job_costing");
  const blocks = await Promise.all(scopes.map(async (sc) => {
    const [sheet, cands] = await Promise.all([
      sb.rpc("attendance_sheet", { p_event: id, p_date: sc.work_date, p_scope: sc.scope_org }),
      sc.can_assign ? sb.rpc("lead_candidates", { p_event: id, p_date: sc.work_date, p_scope: sc.scope_org }) : Promise.resolve({ data: [] }),
    ]);
    return { sc, lines: (sheet.data ?? []) as Line[], cands: (cands.data ?? []) as { user_id: string; full_name: string }[] };
  }));

  return (
    <section className="box" id="checkin" data-testid="checkin-box">
      <div className="bh"><h2>Crew check-in</h2></div>
      <p className="small mut" style={{ marginBottom: 10 }}>Each show day has a Production Lead (covers all crew, including your in-house team) and a Labor Lead for each outside labor company (covers its own crew). Only the assigned lead checks crew in and out.</p>
      {blocks.map(({ sc, lines, cands }) => {
        const key = `${sc.work_date}-${sc.scope_org}`;
        const sheets = files.filter((f) => f.sheet_date === sc.work_date && f.sheet_scope === sc.scope_org);
        return (
          <div key={key} className="box flat" style={{ marginBottom: 12 }} data-testid="checkin-scope" data-scope={sc.scope_kind}>
            <div className="hrow">
              <span><b>{fmtDate(sc.work_date)}</b> · {sc.scope_name} <span className="small mut">({sc.scope_kind === "production" ? "Production Lead, all crew" : "Labor Lead, its crew"})</span></span>
              <span className="small" data-testid="lead-name">{sc.lead_name ? <>Lead: <b>{sc.lead_name}</b>{sc.is_lead ? " (you)" : ""}</> : <span className="mut">No lead yet</span>}</span>
            </div>
            {sc.can_assign && (
              <form action={assignLead} className="inl">
                <input type="hidden" name="event" value={id} /><input type="hidden" name="date" value={sc.work_date} /><input type="hidden" name="scope" value={sc.scope_org} />
                <label className="f">{sc.lead_user ? "Change lead" : "Assign lead"}
                  <select name="user" required defaultValue={sc.lead_user ?? ""} data-testid="lead-select">
                    <option value="" disabled>Choose…</option>
                    {cands.map((c) => <option key={c.user_id} value={c.user_id}>{c.full_name}</option>)}
                  </select></label>
                <button className="btn sm" data-testid="assign-lead">Save lead</button>
              </form>
            )}
            <table className="stack checkin-t" style={{ marginTop: 8 }}><thead><tr><th>Crew</th><th>Position</th><th>Call</th><th>In</th><th>Out</th>{sc.is_lead && <th></th>}</tr></thead>
              <tbody>{lines.map((l) => (
                <tr key={l.offer_id} data-testid="checkin-row">
                  <td data-l="Crew"><div><b>{l.crew_name}</b><div className="small mut ci-m">{l.position} · call {fmtTime(l.call_time)}</div></div>{sc.scope_kind === "production" && l.labor_name ? <div className="small mut" data-testid="checkin-team">{l.labor_name === sc.scope_name ? "In-house team" : l.labor_name}</div> : null}</td>
                  <td data-l="Position" className="ci-d">{l.position}</td><td data-l="Call" className="ci-d">{fmtTime(l.call_time)}</td>
                  <td data-l="In" data-testid="time-in-cell">{l.time_in ? fmtTime(l.time_in) : "—"}{l.in_source && l.in_source !== "app" ? <div className="small mut">{src(l.in_source)}</div> : null}</td>
                  <td data-l="Out" data-testid="time-out-cell">{l.time_out ? fmtTime(l.time_out) : "—"}{l.out_source && l.out_source !== "app" ? <div className="small mut">{src(l.out_source)}</div> : null}</td>
                  {sc.is_lead && (
                    <td className="ci-act">
                      <div className="row">
                        {!l.time_in && (queuedTaps ? <QueuedCheck offer={l.offer_id} act="in" name={l.crew_name} /> : <form action={checkCrew}><input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={l.offer_id} /><input type="hidden" name="act" value="in" /><button className="btn ok sm" data-testid="check-in">Check in</button></form>)}
                        {l.time_in && !l.time_out && (queuedTaps ? <QueuedCheck offer={l.offer_id} act="out" name={l.crew_name} /> : <form action={checkCrew}><input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={l.offer_id} /><input type="hidden" name="act" value="out" /><button className="btn sm" data-testid="check-out">Check out</button></form>)}
                      </div>
                      <details className="small" style={{ marginTop: 4 }}>
                        <summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="fix-times">Fix or enter paper times</summary>
                        <form action={fixAttendance} className="inl">
                          <input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={l.offer_id} />
                          <label className="f short">In<input name="in" type="time" required defaultValue={l.time_in?.slice(0, 5)} data-testid="fix-in" /></label>
                          <label className="f short">Out<input name="out" type="time" defaultValue={l.time_out?.slice(0, 5)} data-testid="fix-out" /></label>
                          <label className="f">Reason<input name="reason" placeholder="Needed for corrections" data-testid="fix-reason" /></label>
                          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" name="paper" value="1" data-testid="fix-paper" /> From the paper sign-in sheet</label>
                          <button className="btn sm pri" data-testid="save-times">Save times</button>
                        </form>
                      </details>
                    </td>
                  )}
                </tr>
              ))}</tbody></table>
            <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
              <Link className="btn sm ghost" href={`/events/${id}/sheet?date=${sc.work_date}&scope=${sc.scope_org}`} target="_blank" data-testid="print-sheet">Print sign-in sheet / PDF</Link>
              {sheets.map((f) => <a key={f.id} className="small" href={f.url} target="_blank" rel="noreferrer" data-testid="signed-sheet">{f.name}</a>)}
            </div>
            {canUpload && (
              <form action={uploadFile} className="inl" style={{ marginTop: 6 }}>
                <input type="hidden" name="event" value={id} /><input type="hidden" name="sheet_date" value={sc.work_date} /><input type="hidden" name="sheet_scope" value={sc.scope_org} />
                <input type="file" name="file" required className="small" data-testid="sheet-file" /><button className="btn sm" data-testid="upload-sheet">Upload signed sheet</button>
              </form>
            )}
          </div>
        );
      })}
      <p className="note">Check-in times are kept apart from booked hours and the worked hours techs submit. Every correction keeps the original time in the history. Pilot: check-in is open before show day so the flow can be tested.</p>
    </section>
  );
}
