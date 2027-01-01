import Link from "next/link";
import { Chip, fmtDate } from "./Shell";

// Compact show links for the company dashboards: the first few, then the rest behind "more", so every show can be opened.
type Row = { id: string; name: string; start_date: string; end_date: string; status: string; venue?: string | null; note?: string | null };
export default function ShowRows({ shows, first = 6 }: { shows: Row[]; first?: number }) {
  const row = (e: Row) => (
    <Link key={e.id} href={`/events/${e.id}`} className="hrow" data-testid="show-row">
      <span><b>{e.name}</b><div className="small mut">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ""}{e.venue ? ` · ${e.venue}` : ""}{e.note ? ` · ${e.note}` : ""}</div></span>
      <span className="ph-acts"><Chip s={e.status} /></span>
    </Link>);
  return <div className="list">{shows.slice(0, first).map(row)}
    {shows.length > first && <details className="ph-moreshows"><summary>{shows.length - first} more</summary><div className="list">{shows.slice(first).map(row)}</div></details>}</div>;
}
