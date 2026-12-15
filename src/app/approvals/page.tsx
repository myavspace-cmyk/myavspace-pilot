import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { approvalCards, type ChangeRow, type RevRow } from "@/lib/approvals";
import { answerChange } from "./actions";
import SubmitOnce from "./SubmitOnce";
import "./approvals.css";

// Change-order approvals for planners, built for phones: every change waiting on you, its price and impact, and
// one-tap answers. Ships disabled (MAVS_FEATURES must include change_approvals).
export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("change_approvals")) notFound();
  const sp = await searchParams;
  const s = await requireUser();
  const isPlanner = s.memberships.some((m) => m.orgs?.kind === "planner");
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/approvals" title="Approvals">
      <div className="head"><div><h1>Approvals</h1><p className="sub">Change requests priced by production and waiting for your answer.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />{body}</Shell>);
  if (!isPlanner) return shell(<div className="empty" data-testid="approvals-not-planner">Approvals are for event planners. <Link href="/">Back to your shows</Link></div>);

  const { data: cr, error: crErr } = await s.supabase.from("change_requests").select("id, event_id, title, details, status, created_at, events(name, start_date)").eq("status", "proposed");
  const ids = (cr ?? []).map((c) => c.id);
  const { data: rv, error: rvErr } = ids.length ? await s.supabase.from("change_revisions").select("change_id, rev_no, lines, subtotal, tax_rate, total, crew_need, impact, created_at").in("change_id", ids)
    : { data: [], error: null };
  if (crErr || rvErr) return shell(<div className="flash err" role="alert" data-testid="approvals-error">Couldn&apos;t load your approvals. Refresh the page to try again.</div>);
  const { cards, missingRevision } = approvalCards((cr ?? []) as unknown as ChangeRow[], (rv ?? []) as unknown as RevRow[]);

  return shell(<>
    {missingRevision > 0 && <div className="flash err small" role="alert" data-testid="approvals-incomplete">{missingRevision} change{missingRevision === 1 ? "" : "s"} couldn&apos;t be shown because the price details didn&apos;t load. Open the show to answer {missingRevision === 1 ? "it" : "them"}.</div>}
    {cards.length === 0 ? <div className="empty" data-testid="approvals-empty">Nothing waiting for your approval.</div> : (
      <div className="ap-list">{cards.map(({ change: c, event, rev: r }) => (
        <article key={c.id} className="box ap-card" data-testid="approval-card" aria-labelledby={`ap-${c.id}`}>
          <div className="small mut"><Link href={`/events/${c.event_id}`}>{event?.name ?? "Show"}</Link>{event ? ` · ${fmtDate(event.start_date)}` : ""} · revision {r.rev_no}</div>
          <h2 id={`ap-${c.id}`} className="ap-title">{c.title}</h2>
          {c.details && <p className="small ap-details">{c.details}</p>}
          <ul className="ap-lines">{r.lines.map((l, i) => <li key={i}><span>{l.label} <span className="mut">× {l.qty}</span></span><span>{money(l.qty * l.rate)}</span></li>)}</ul>
          <div className="ap-total"><span>Change total{Number(r.tax_rate) ? ` (incl. ${Number(r.tax_rate)}% tax)` : ""}</span><b data-testid="approval-total">{money(r.total)}</b></div>
          {(r.crew_need || r.impact) && <dl className="ap-impact small">{r.crew_need && <><dt>Crew</dt><dd>{r.crew_need}</dd></>}{r.impact && <><dt>Schedule / gear</dt><dd>{r.impact}</dd></>}</dl>}
          <p className="small mut">Approving adds {money(r.total)} on top of your approved quote.</p>
          <div className="ap-acts">
            <form action={answerChange}><Hidden c={c.id} e={c.event_id} r={r.rev_no} act="approve" /><SubmitOnce className="btn pri ap-btn" testid="approve" pending="Approving…">Approve {money(r.total)}</SubmitOnce></form>
            <form action={answerChange}><Hidden c={c.id} e={c.event_id} r={r.rev_no} act="decline" /><SubmitOnce className="btn ap-btn" testid="decline" pending="Declining…">Decline</SubmitOnce></form>
          </div>
          <details className="ap-revise"><summary data-testid="revise-toggle">Ask for revisions</summary>
            <form action={answerChange} className="form"><Hidden c={c.id} e={c.event_id} r={r.rev_no} act="revise" />
              <label className="f">What should change?<textarea name="note" required rows={3} data-testid="revise-note" /></label>
              <SubmitOnce className="btn ap-btn" testid="send-revise" pending="Sending…">Send to production</SubmitOnce></form></details>
        </article>))}</div>)}
  </>);
}
function Hidden({ c, e, r, act }: { c: string; e: string; r: number; act: string }) {
  return <><input type="hidden" name="change" value={c} /><input type="hidden" name="event" value={e} /><input type="hidden" name="rev" value={r} /><input type="hidden" name="act" value={act} /></>;
}
