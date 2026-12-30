import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { costWindow, pricingScenario } from "@/lib/ai-cost-report";
import { readAiCosts } from "@/lib/ai-cost-provider";

export const dynamic = "force-dynamic";
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export default async function AiCosts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser();
  const admin = await myAdmin();
  if (!admin || admin.state !== "ok" || (admin.role !== "super_admin" && !admin.permissions.includes("billing"))) notFound();
  const { data: summary, error: summaryError } = await s.supabase.rpc("ai_usage_admin_summary");
  const totals = !summaryError && summary && typeof summary === "object" ? summary as { month_start: string; member_accounts: number; voice_seconds: number; messages: number } : null;
  const sp = await searchParams;
  const window = costWindow(sp.period);
  const result = sp.view === "1" ? await readAiCosts(window) : null;
  const scenario = result?.status === "ok" ? pricingScenario(result.report.total, sp.seats, sp.margin) : null;
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    active="/admin/ai-costs" title="AI Costs">
    <div className="head"><div><h1>AI Costs</h1><p className="sub">Provider-reported usage costs for the dedicated MyAVSpace AI project.</p></div></div>
    <section className="box sec"><h2>Assistant usage this month</h2>
      {totals ? <p>{Math.ceil(totals.voice_seconds / 60)} voice minutes · {totals.messages} messages · {totals.member_accounts} member accounts (UTC)</p> :
        <p className="small mut">Usage reporting is unavailable until the usage migration is applied.</p>}
      <p className="small mut">Voice totals measure recorded input. Provider costs below include processing and spoken replies.</p>
    </section>
    <form method="get" className="row" style={{ gap: 8, alignItems: "end", flexWrap: "wrap" }}>
      <label className="f">Reporting period<select name="period" defaultValue={window.period}>
        <option value="month">This month</option><option value="previous">Last month</option>
      </select></label>
      <button className="btn pri" name="view" value="1">Show actual AI cost</button>
    </form>
    {result?.status === "unconfigured" && <div className="sim-note sec" role="status">Cost reporting is not configured. A dedicated AI project ID and an approved provider reporting credential are required.</div>}
    {result?.status === "error" && <div className="flash err sec" role="alert">Could not retrieve a complete cost report. Check provider access and try again.</div>}
    {result?.status === "ok" && <section className="box sec">
      <h2>Reported total · {usd(result.report.total)}</h2>
      <p className="small mut">{day(window.start)} through {day(window.end - 1)} (UTC). Provider reporting can lag and may differ from the final invoice.</p>
      {!result.report.days.length ? <p>No cost records returned for this period.</p> :
        <table className="stack"><thead><tr><th>Day (UTC)</th><th>Reported cost</th></tr></thead>
          <tbody>{result.report.days.map((d, i) => <tr key={i}><td>{day(d.start)}</td><td>{usd(d.amount)}</td></tr>)}</tbody>
        </table>}
    </section>}
    {result?.status === "ok" && <section className="box sec">
      <h2>Membership cost planning</h2>
      <p className="small mut">Allocate the reported project cost across paying seats for the selected period. AI is included in existing memberships. This scenario estimates the membership revenue per seat needed to cover AI at the target margin. It excludes hosting, payment fees and other expenses.</p>
      <form method="get" className="row" style={{ gap: 8, alignItems: "end", flexWrap: "wrap" }}>
        <input type="hidden" name="period" value={window.period} /><input type="hidden" name="view" value="1" />
        <label className="f">Paying seats<input name="seats" type="number" min="1" max="1000000" step="1" required defaultValue={sp.seats ?? ""} /></label>
        <label className="f">Target gross margin (%)<input name="margin" type="number" min="0" max="95" step="0.01" required defaultValue={sp.margin ?? ""} /></label>
        <button className="btn">Calculate</button>
      </form>
      {scenario && <p>AI cost per paying seat <b>{usd(scenario.costPerSeat)}</b> · Revenue needed per seat for this AI-only margin <b>{usd(scenario.pricePerSeat)}</b></p>}
      {(sp.seats || sp.margin) && !scenario && <p role="alert">Enter a valid seat count and margin from 0 to 95%.</p>}
    </section>}
    <p className="small mut sec">Use a project dedicated to the assistant to keep unrelated API costs out of this report. This report does not change member prices or charge anyone.</p>
  </Shell>;
}
