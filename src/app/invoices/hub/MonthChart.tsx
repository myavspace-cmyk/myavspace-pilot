// Money paid per month: 12 bars on a computer, the last 6 on a phone. Each bar shows its amount, so no hover is needed;
// exact amounts are in the accessible label.
import Link from "next/link";
import { money } from "@/app/Shell";
import { shortMoney, sum, type Month } from "@/lib/invoice-hub";

export default function MonthChart({ months, title, more }: { months: Month[]; title: string; more?: string }) {
  const top = Math.max(...months.map((m) => m.total), 1), half = months.length - 6;
  return (
    <section className="box ih-chart" data-testid="month-chart" aria-label={title}>
      <div className="ih-chart-h"><h2>{title}</h2><span className="mut"><span className="ih-wide">{money(sum(months.map((m) => m.total)))} in {months.length} months</span><span className="ih-narrow">{money(sum(months.slice(half).map((m) => m.total)))} in 6 months</span></span></div>
      <ol>{months.map((m, k) => (
        <li key={m.key} className={k < half ? "ih-old" : undefined} title={`${m.long}: ${money(m.total)}`}>
          <span className="ih-plot"><span aria-hidden="true">{shortMoney(m.total)}</span><i style={{ height: `${Math.max(2, Math.round((m.total / top) * 110))}px` }} /></span>
          <span aria-hidden="true">{m.name}</span><span className="ih-sr">{m.long}: {money(m.total)}</span></li>))}</ol>
      {more && <Link className="btn" href={more} data-testid="hub-numbers">See all your numbers</Link>}
    </section>);
}
