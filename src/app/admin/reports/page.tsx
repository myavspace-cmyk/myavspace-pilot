import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { CAT } from "@/lib/memberships";
import { SERIES, fmtN, nums, range, total, type Report } from "@/lib/reports";
import BarChart from "./BarChart";

// Reports & Analytics: real pilot data only. Every chart has a total, tooltips and a table; everything exports to CSV.
const PRESETS: [string, string][] = [["30d", "Last 30 days"], ["90d", "Last 90 days"], ["ytd", "This year"], ["12m", "Last 12 months"]];

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const rg = range(sp);
  const { data, error } = await s.supabase.rpc("admin_reports", { p_from: rg.from, p_to: rg.to });
  const r = data as Report | null;
  const qs = `from=${rg.from}&to=${rg.to}`;
  const tile = (label: string, value: string, note?: string) => <div className="rpt-tile"><span className="small mut">{label}</span><b>{value}</b>{note && <span className="small mut">{note}</span>}</div>;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/reports" title="Reports & Analytics">
      <div className="head"><div><h1>Reports &amp; Analytics</h1><p className="sub">Real activity on MyAVSpace. During the pilot every company, person and show is fictional test data.</p></div>
        {r && <a className="btn sm" href={`/admin/reports/export?${qs}`} data-testid="rpt-export">Download CSV</a>}</div>
      <Flash err={error ? (error.message.includes("ADMIN_DENIED") ? "Your admin role doesn't include analytics." : error.message) : undefined} />
      <form className="row rpt-filters" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 16 }} data-testid="rpt-filters">
        {PRESETS.map(([k, l]) => <Link key={k} className={`chip ${rg.preset === k ? "blue" : ""}`} href={`/admin/reports?range=${k}`}>{l}</Link>)}
        <label className="small">From<input type="date" name="from" defaultValue={rg.from} /></label>
        <label className="small">To<input type="date" name="to" defaultValue={rg.to} /></label>
        <button className="btn sm">Apply</button>
      </form>
      {r && <>
        <p className="small mut">Showing {new Date(`${rg.from}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} to {new Date(`${rg.to}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, by {r.grain}.</p>
        <div className="rpt-tiles">
          {tile("Accounts", fmtN(Number(r.total_accounts)), `${fmtN(total(r, "signups"))} new in this period`)}
          {tile("Crew offers confirmed", fmtN(total(r, "offers_confirmed")), `of ${fmtN(total(r, "offers_sent"))} sent`)}
          {tile("Approved hours", fmtN(total(r, "hours"), "h"), Number(r.hours_submitted) ? `${fmtN(Number(r.hours_submitted), "h")} waiting for approval` : undefined)}
          {tile("Quiz pass rate", total(r, "quiz_attempts") ? `${Math.round(100 * total(r, "quiz_passes") / total(r, "quiz_attempts"))}%` : "—", `${fmtN(total(r, "quiz_attempts"))} attempts`)}
          {tile("Sponsored click rate", total(r, "ad_impressions") ? `${(100 * total(r, "ad_clicks") / total(r, "ad_impressions")).toFixed(1)}%` : "—", `${fmtN(total(r, "ad_impressions"))} views`)}
          {(() => { const m = r.messages as { sent: number; delivered: number; read: number }; return tile("Messages read", m.delivered ? `${Math.round(100 * m.read / m.delivered)}%` : "—", `${m.sent} message${m.sent === 1 ? "" : "s"} sent`); })()}
        </div>

        <section className="box sec"><h2 style={{ marginTop: 0 }}>Accounts by type</h2>
          <div className="rpt-hbars">{Object.entries(CAT).map(([k, l]) => { const all = (r.accounts_by_category as Record<string, number>)[k] ?? 0; const nw = (r.new_by_category as Record<string, number>)[k] ?? 0;
            const max = Math.max(...Object.values(r.accounts_by_category as Record<string, number>), 1);
            return <div key={k} className="rpt-hbar"><span>{l}</span><span className="rpt-track"><i style={{ width: `${(100 * all) / max}%` }} /></span><b>{all}</b><span className="small mut">{nw ? `+${nw} new` : ""}</span></div>; })}</div>
          <p className="small mut">Sign-up requests in this period: {Object.entries(r.requests as Record<string, number>).map(([k, n]) => `${n} ${k}`).join(", ") || "none"}.
            Plans: {(r.plan_mix as { plan: string; status: string; n: number }[]).map((p) => `${p.n} on ${p.plan} (${p.status})`).join(", ") || "none recorded"}; {String(r.payers_without_plan)} accounts or companies have no plan.
            Promo codes used: {String(r.promo_redemptions)}.</p>
        </section>

        {[...new Set(SERIES.map((x) => x.group))].map((g) => (
          <section key={g} className="sec"><h2>{g}</h2>
            <div className="rpt-grid">{SERIES.filter((x) => x.group === g).map((x) => <BarChart key={x.key} title={x.label} values={nums(r, x.key)} buckets={r.buckets} grain={r.grain} unit={x.unit} />)}</div>
            {g === "Skills" && <>
              {(r.quiz_by_position as { position: string; attempts: number; passed: number }[]).length > 0 && <table className="sc-table small" style={{ marginTop: 10 }}><thead><tr><th>Position</th><th>Attempts</th><th>Passed</th><th>Pass rate</th></tr></thead>
                <tbody>{(r.quiz_by_position as { position: string; attempts: number; passed: number }[]).map((q) => <tr key={q.position}><td>{q.position}</td><td>{q.attempts}</td><td>{q.passed}</td><td>{Math.round(100 * q.passed / q.attempts)}%</td></tr>)}</tbody></table>}
              <p className="small mut">Gear quizzes finished: {(r.gear_quizzes as { done: number; passed: number }).done} ({(r.gear_quizzes as { done: number; passed: number }).passed} passed). Certifications verified: {String(r.certs_verified)}.</p>
            </>}
            {g === "Community" && <p className="small mut">Suggestions: {String(r.suggestions)} new, {String(r.suggestion_votes)} votes.</p>}
          </section>))}
        <p className="small mut">Revenue figures are under <Link href="/admin/fees">Revenue &amp; Billing</Link>.</p>
      </>}
    </Shell>
  );
}
