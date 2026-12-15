import Link from "next/link";
import type { Issue } from "@/lib/consistency";
import { addCheckTask } from "./check-actions";
import { checkTaskTitle } from "@/lib/check-task";

// Labor and equipment checks: read-only list of mismatches. Hidden when there's nothing to say; a failed read says so.
// With check_tasks on (taskOrg set), each check can become a task for the viewer's company, once.
export default function ConsistencyChecks({ issues, error, eventId, taskOrg = null, openTasks = [] }:
  { issues: Issue[]; error: boolean; eventId?: string; taskOrg?: string | null; openTasks?: string[] }) {
  if (error) return <div className="flash err small" role="alert" data-testid="checks-error">Labor and gear checks couldn&apos;t load. Refresh the page to try again.</div>;
  if (!issues.length) return null;
  const open = new Set(openTasks);
  return (
    <section className="box sec" data-testid="consistency-checks" aria-labelledby="cc-h">
      <div className="bh"><h2 id="cc-h">Labor and gear checks</h2><span className="small mut">{issues.length} to review</span></div>
      <ul className="list" style={{ margin: 0, padding: 0, listStyle: "none" }}>{issues.map((x) => (
        <li key={x.id} className="hrow" data-testid="check" data-level={x.level}>
          <span><span className={`chip ${x.level === "warn" ? "amber" : ""}`}>{x.level === "warn" ? "Check" : "Note"}</span> {x.text}</span>
          <span className="row" style={{ gap: 8, alignItems: "center" }}>
            {x.href && <Link className="small" href={x.href}>Open</Link>}
            {taskOrg && eventId && (open.has(checkTaskTitle(x.text))
              ? <span className="small mut" data-testid="check-task-exists">On tasks</span>
              : <form action={addCheckTask}><input type="hidden" name="event" value={eventId} /><input type="hidden" name="org" value={taskOrg} />
                  <input type="hidden" name="text" value={x.text} /><button className="btn sm" data-testid="check-add-task">Add as task</button></form>)}
          </span>
        </li>))}</ul>
    </section>
  );
}
