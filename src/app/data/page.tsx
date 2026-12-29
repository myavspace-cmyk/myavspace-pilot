import Link from "next/link";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { flagLines, marginBand, money, type Flags } from "@/lib/job-costing";
import { jobSession } from "./org";

// Job costing overview: every show in the last 6 months and ahead, with revenue, cost so far, profit and what needs attention.
type Show = { event_id: string; name: string; venue: string | null; start_date: string; end_date: string; status: string;
  revenue: number; cost: number; profit: number; margin: number | null; labor_planned: number; flags: Flags };
const BAND: Record<string, string> = { good: "Healthy", thin: "Thin", risk: "At risk", none: "No revenue yet" };

export default async function JobOverview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { s, org } = await jobSession(); const sp = await searchParams;
  const { data, error } = org ? await s.supabase.rpc("job_overview", { p_org: org }) : { data: null, error: { message: "no org" } };
  const shows = (data ?? []) as Show[];
  const totals = shows.reduce((a, x) => ({ revenue: a.revenue + x.revenue, cost: a.cost + x.cost }), { revenue: 0, cost: 0 });
  const attention = shows.filter((x) => flagLines(x.flags).length);
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/data" title="Data">
    <div className="head"><div><h1>Job costing</h1><p className="sub">Profit per show: approved quote and add-ons, minus crew hours, outside labor, sub-rentals and other costs.</p></div>
      <div className="row"><Link className="btn" href="/data/settings">Overtime, approvers &amp; pay rates</Link></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error ? <div className="empty">Job costing is for your company&apos;s admins and the approvers they choose.</div> :
     !shows.length ? <div className="empty">No shows in the last 6 months or coming up.</div> : <>
      <div className="jc-tiles">
        <div className="box jc-tile"><span className="small mut">Revenue</span><b>{money(totals.revenue)}</b></div>
        <div className="box jc-tile"><span className="small mut">Cost so far</span><b>{money(totals.cost)}</b></div>
        <div className="box jc-tile"><span className="small mut">Profit</span><b>{money(totals.revenue - totals.cost)}</b>
          <span className="small mut">{totals.revenue > 0 ? `${Math.round((totals.revenue - totals.cost) / totals.revenue * 1000) / 10}% margin` : ""}</span></div>
        <div className="box jc-tile"><span className="small mut">Shows needing attention</span><b>{attention.length}</b></div>
      </div>
      <section className="box"><table className="stack jc-t"><thead><tr><th>Show</th><th>Dates</th><th className="num">Revenue</th><th className="num">Cost</th><th className="num">Profit</th><th>Margin</th><th>Needs attention</th></tr></thead>
        <tbody>{shows.map((x) => { const band = marginBand(x.margin); const fl = flagLines(x.flags); return <tr key={x.event_id} data-testid="jc-row">
          <td data-l="Show"><Link href={`/data/${x.event_id}`}><b>{x.name}</b></Link>{x.venue ? <div className="small mut">{x.venue}</div> : null}</td>
          <td data-l="Dates">{fmtDate(x.start_date)}{x.end_date !== x.start_date ? ` – ${fmtDate(x.end_date)}` : ""}</td>
          <td data-l="Revenue" className="num">{money(x.revenue)}</td><td data-l="Cost" className="num">{money(x.cost)}</td>
          <td data-l="Profit" className="num"><b>{money(x.profit)}</b></td>
          <td data-l="Margin"><span className={`jc-band ${band}`}>{x.margin == null ? "" : `${x.margin}% · `}{BAND[band]}</span></td>
          <td data-l="Needs attention" className="small">{fl.length ? fl.slice(0, 2).join(" · ") + (fl.length > 2 ? ` · +${fl.length - 2} more` : "") : <span className="mut">Nothing</span>}</td>
        </tr>; })}</tbody></table></section>
      <p className="small mut">Cost so far counts approved crew hours only; crew hours still waiting for approval are flagged, not counted.</p>
    </>}
  </Shell>;
}
