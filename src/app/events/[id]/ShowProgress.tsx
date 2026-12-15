import Link from "next/link";
import type { Progress, StepState } from "@/lib/show-progress";
import "./progress.css";

// Show progress tracker: read-only view of where the show stands and who acts next (see src/lib/show-progress.ts).
const ICON: Record<StepState, string> = { done: "✓", current: "●", todo: "○", na: "–" };
const STATE: Record<StepState, string> = { done: "Done", current: "In progress", todo: "Not started", na: "Not shown to you" };

export default function ShowProgress({ p, eventStatus }: { p: Progress; eventStatus: string }) {
  return (
    <section className="box sec sp" data-testid="show-progress" aria-labelledby="sp-h">
      <div className="bh"><h2 id="sp-h">Show progress</h2><span className="small mut">Status: <span data-testid="sp-event-status">{eventStatus}</span></span></div>
      <div className="sp-head">
        <div><span className="small mut">Stage</span><b data-testid="sp-stage">{p.stage}</b></div>
        {p.next && <div className="sp-next" data-testid="sp-next"><span className="small mut">Next</span>
          <b>{p.next.href ? <Link href={p.next.href}>{p.next.action}</Link> : p.next.action}</b>{p.next.owner && <span className="small mut"> · {p.next.owner}</span>}</div>}
      </div>
      <div className="sp-ready" data-testid="sp-ready">
        {p.staffing && <span className={`chip ${p.staffing.have >= p.staffing.need ? "green" : "amber"}`} data-testid="sp-crew">
          {p.staffing.unit === "positions" ? "Crew filled" : "Crew confirmed"} {p.staffing.have}/{p.staffing.need}</span>}
        {p.gearList && <span className={`chip ${p.gearList === "ready" ? "green" : p.gearList === "open" ? "amber" : ""}`} data-testid="sp-gear">
          {p.gearList === "ready" ? "Gear ready" : p.gearList === "open" ? "Gear not ready" : "No gear list"}</span>}
        <span className="chip" data-testid="sp-client">Client approval: {p.clientApproval}</span>
      </div>
      <ol className="sp-steps">
        {p.steps.map((s) => (
          <li key={s.key} className={`sp-step sp-${s.state}`} data-testid="sp-step" data-step={s.key} data-state={s.state}>
            <span className="sp-ico" aria-hidden="true">{ICON[s.state]}</span>
            <span className="sp-body"><b>{s.href ? <Link href={s.href}>{s.label}</Link> : s.label}</b> <span className="sr-only">({STATE[s.state]})</span>
              <span className="small">{s.detail}</span>{s.owner && s.state !== "done" && s.state !== "na" && <span className="small mut"> · {s.owner}</span>}</span>
          </li>))}
      </ol>
      {p.dependencies.length > 0 && <ul className="sp-deps small" data-testid="sp-deps">{p.dependencies.map((d) => <li key={d}>{d}</li>)}</ul>}
    </section>
  );
}
