// "Your numbers": the last 12 months of invoices in plain totals. Shared by /billing/numbers and /invoices/numbers.
import { money } from "@/app/Shell";
import { numbers, type Dir, type HubInvoice } from "@/lib/invoice-hub";
import type { Problem } from "@/lib/invoice-hub-data";
import MonthChart from "./MonthChart";
import "./hub.css";

const days = (n: number | null) => (n === null ? "—" : `${n} day${n === 1 ? "" : "s"}`);
function Bars({ title, rows, empty }: { title: string; rows: { name: string; total: number; note?: string }[]; empty: string }) {
  const top = Math.max(...rows.map((r) => r.total), 1);
  return (
    <section className="box ih-bars"><h2>{title}</h2>
      {rows.length === 0 ? <p className="mut">{empty}</p> : <ul>{rows.map((r) => (
        <li key={r.name}><div><b>{r.name}</b><b>{money(r.total)}</b></div><span className="ih-track"><i style={{ width: `${Math.round((r.total / top) * 100)}%` }} /></span>{r.note && <small>{r.note}</small>}</li>))}</ul>}
    </section>);
}
export default function NumbersView({ list, problems, full, dirs, today, exportHref }: { list: HubInvoice[]; problems: Problem[]; full: boolean; dirs: Dir[]; today: string; exportHref: string }) {
  const a = dirs.includes("in") ? "in" : "out", inn = a === "in", x = numbers(list.filter((i) => i.dir === a), today);
  const both = dirs.length > 1, out = both ? numbers(list.filter((i) => i.dir === "out"), today) : null;
  const tiles: [string, string][] = [[inn ? "You billed" : "Billed to you", money(x.billed)], [inn ? "Paid to you" : "You paid", money(x.paid)], [inn ? "Still owed to you" : "You still owe", money(x.owed)], [inn ? "Clients pay in" : "You pay in", days(x.days)],
    ...(out ? [["You paid out", money(out.paid)], ["Left after paying crew", money(x.paid - out.paid)]] as [string, string][] : [["Average a month", money(x.paid / 12)]] as [string, string][])];
  if (problems.length) return <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load {problems.map((p) => p.what).join(" and ")}, so the totals would be wrong. Refresh the page to try again.</div>;
  const people = (l: typeof x.people) => l.slice(0, 15).map((p) => ({ name: p.name, total: p.total, note: `${p.count} invoice${p.count === 1 ? "" : "s"}${p.days === null ? "" : `, paid in about ${days(p.days)}`}` }));
  return (
    <div className="ih" data-testid="numbers">
      <dl className="ih-tiles">{tiles.map(([k, v]) => <div key={k} className="box"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <MonthChart months={x.months} title={inn ? "Paid to you by month" : "You paid by month"} />
      <div className="ih-cols">
        <Bars title={inn ? "Who paid you" : "Who you paid"} rows={people(x.people)} empty="No payments recorded in the last 12 months." />
        <Bars title={inn ? "What you’re still owed" : "What you owe"} rows={x.ages.map((b) => ({ name: b.name, total: b.total, note: b.count ? `${b.count} invoice${b.count === 1 ? "" : "s"}` : undefined }))} empty="" />
        {out && <Bars title="Who you paid" rows={people(out.people)} empty="No payments recorded in the last 12 months." />}
      </div>
      {out && <MonthChart months={out.months} title="You paid by month" />}
      <a className="btn" href={exportHref} download data-testid="numbers-export">Download as a spreadsheet</a>
      <p className="small mut">Counts invoices in MyAVSpace only, from {new Date(x.since + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" })} on. Money counts in the month it was marked paid.{out ? " “Left after paying crew” leaves out receipts, rentals, taxes and other costs." : ""}{full ? " Totals cover the newest 1,000 invoices of each kind." : ""}</p>
    </div>);
}
