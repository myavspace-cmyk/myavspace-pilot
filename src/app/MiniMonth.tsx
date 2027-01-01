import Link from "next/link";
import { dashboardMonthGrid } from "@/lib/dashboard-schedule";

// Compact month for the company dashboards, matching the freelancer dashboard's calendar. Each workstation passes its
// own marks: "main" (filled) and "need" (outlined, wins when a day has both).
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Every date from start to end that falls in `month` (YYYY-MM). */
export function datesInMonth(start: string, end: string, month: string): string[] {
  return dashboardMonthGrid(month).filter((d) => d.startsWith(month) && d >= start && d <= end);
}

export default function MiniMonth({ where, today, main, need, mainLabel, needLabel, href, linkLabel = "Calendar", error }: {
  /** Shown twice: at the top on phones, in the side column otherwise. CSS displays only one. */
  where: "side" | "phone"; today: string; main: Iterable<string>; need?: Iterable<string>; mainLabel: string; needLabel?: string; href?: string; linkLabel?: string;
  /** What couldn't be loaded; marks may be missing, so say so. */
  error?: string | null }) {
  const month = today.slice(0, 7);
  const filled = new Set(main), open = new Set(need ?? []);
  const grid = dashboardMonthGrid(month);
  const weeks = Array.from({ length: grid.length / 7 }, (_, w) => grid.slice(w * 7, w * 7 + 7)).filter((wk) => wk.some((d) => d.startsWith(month)));
  const title = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className={`box ph-cal-${where}`} data-testid={where === "side" ? "ph-calendar" : "ph-calendar-phone"} aria-labelledby={`ph-cal-h-${where}`}>
      <div className="bh"><h2 id={`ph-cal-h-${where}`}>{title}</h2>{href && <Link className="ph-more" href={href}>{linkLabel}</Link>}</div>
      {error && <div className="flash err" role="alert" data-testid="calendar-error">Couldn&apos;t load {error}, so the calendar may be incomplete.</div>}
      <table className="ph-cal">
        <caption className="sr-only">{title}: {mainLabel}{needLabel ? `, ${needLabel}` : ""}</caption>
        <thead><tr>{DOW.map((d) => <th key={d} scope="col"><span aria-hidden="true">{d[0]}</span><span className="sr-only">{d}</span></th>)}</tr></thead>
        <tbody>{weeks.map((wk) => <tr key={wk[0]}>{wk.map((d) => {
          if (!d.startsWith(month)) return <td key={d} />;
          const label = open.has(d) ? needLabel : filled.has(d) ? mainLabel : undefined;
          const cls = [open.has(d) ? "need" : filled.has(d) ? "main" : "", d === today ? "now" : "", d < today ? "past" : ""].filter(Boolean).join(" ");
          return <td key={d} className={cls || undefined} title={label} aria-current={d === today ? "date" : undefined}>{Number(d.slice(8))}{label && <span className="sr-only">, {label}</span>}</td>;
        })}</tr>)}</tbody>
      </table>
      <div className="ph-legend small mut" aria-hidden="true"><span><i className="main" />{mainLabel}</span>{needLabel && <span><i className="need" />{needLabel}</span>}</div>
    </section>
  );
}
