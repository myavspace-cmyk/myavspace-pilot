import Link from "next/link";
import type { Issue } from "@/lib/consistency";

// Labor and equipment checks: read-only list of mismatches. Hidden when there's nothing to say; a failed read says so.
export default function ConsistencyChecks({ issues, error }: { issues: Issue[]; error: boolean }) {
  if (error) return <div className="flash err small" role="alert" data-testid="checks-error">Labor and gear checks couldn&apos;t load. Refresh the page to try again.</div>;
  if (!issues.length) return null;
  return (
    <section className="box sec" data-testid="consistency-checks" aria-labelledby="cc-h">
      <div className="bh"><h2 id="cc-h">Labor and gear checks</h2><span className="small mut">{issues.length} to review</span></div>
      <ul className="list" style={{ margin: 0, padding: 0, listStyle: "none" }}>{issues.map((x) => (
        <li key={x.id} className="hrow" data-testid="check" data-level={x.level}>
          <span><span className={`chip ${x.level === "warn" ? "amber" : ""}`}>{x.level === "warn" ? "Check" : "Note"}</span> {x.text}</span>
          {x.href && <Link className="small" href={x.href}>Open</Link>}
        </li>))}</ul>
    </section>
  );
}
