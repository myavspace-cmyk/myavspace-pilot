import Link from "next/link";
// Small "Report" link on listings; opens a report to MyAVSpace moderators about this item.
export default function ReportLink({ type, id }: { type: "gig" | "job" | "class" | "post" | "org" | "user"; id: string }) {
  return <Link href={`/support/new?kind=report&type=${type}&id=${id}`} className="small mut report-link" data-testid="report-link" title="Report this to MyAVSpace">Report</Link>;
}
