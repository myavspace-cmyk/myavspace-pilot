import { isProductionMember } from "@/lib/production-home";
import { platformToday, showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { removeTask, saveTask, toggleTask } from "./actions";

type Task = { id: string; org_id: string; event_id: string | null; title: string; owner: string | null; due: string | null; done: boolean; orgs: { name: string } | null; events: { name: string } | null };
const TABS: [string, string][] = [["all", "All"], ["mine", "Mine"], ["open", "Open"], ["done", "Done"]];

export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "all";
  const [{ data, error: tasksErr }, { data: who }, { data: evs }, todayRpc] = await Promise.all([
    s.supabase.from("tasks").select("id, org_id, event_id, title, owner, due, done, orgs(name), events(name)").order("due", { ascending: true, nullsFirst: false }),
    m ? s.supabase.rpc("task_assignees", { p_org: m.org_id }) : Promise.resolve({ data: [] }),
    m ? s.supabase.from("events").select("id, name").order("start_date") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    s.supabase.rpc("pilot_today"),
  ]);
  let list = (data ?? []) as unknown as Task[];
  if (!m) list = list.filter((t) => t.owner === s.user.id);
  if (tab === "mine") list = list.filter((t) => t.owner === s.user.id);
  if (tab === "open") list = list.filter((t) => !t.done);
  if (tab === "done") list = list.filter((t) => t.done);
  const people = (who ?? []) as { user_id: string; full_name: string; kind: string }[];
  const ownerIds = [...new Set(list.map((t) => t.owner).filter(Boolean))] as string[];
  const { data: on } = ownerIds.length ? await s.supabase.rpc("people_names", { p_ids: ownerIds }) : { data: [] };
  const names = new Map(((on ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const groups = new Map<string, Task[]>();
  list.forEach((t) => { const k = t.events?.name ?? "General"; groups.set(k, [...(groups.get(k) ?? []), t]); });
  // Platform date, as on Schedule and Notifications (the server clock is UTC, a day ahead every evening in Chicago).
  const clock = platformToday(todayRpc);
  const today = clock.today;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={isProductionMember(s) !== null} fx={showFreelancerHome(s)} active="/tasks" title="Tasks">
      <div className="head"><div><h1>{m ? "Checklists" : "My tasks"}</h1><p className="sub">{m ? "Assign checklist items with owners and due dates." : "Tasks companies assigned to you."}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {clock.fallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;overdue&quot; uses the default platform time zone (Chicago).</div>}
      <div className="tabs">{TABS.map(([k, l]) => <Link key={k} href={k === "all" ? "/tasks" : `/tasks?tab=${k}`} className={tab === k ? "on" : ""}>{l}</Link>)}</div>
      {m && (
        <form action={saveTask} className="box inl sec">
          <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="tab" value={tab} />
          <label className="f" style={{ flex: 2 }}>Task<input name="title" required maxLength={200} placeholder="e.g. Send the run of show to all crew" data-testid="task-title" /></label>
          <label className="f">Owner<select name="owner" data-testid="task-owner"><option value="">Unassigned</option>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}{p.kind === "crew" ? " (crew)" : ""}</option>)}</select></label>
          <label className="f short">Due<input name="due" type="date" data-testid="task-due" /></label>
          <label className="f">Show<select name="event"><option value="">General</option>{(evs ?? []).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <button className="btn pri" data-testid="add-task">Add task</button>
        </form>
      )}
      {tasksErr ? <div className="flash err" data-testid="load-error">Tasks couldn&apos;t load. Refresh to try again.</div> : list.length === 0 && <div className="empty">{m ? "No tasks here." : "Nothing assigned to you."}</div>}
      {[...groups.entries()].map(([g, ts]) => (
        <section key={g} className="box sec"><div className="bh"><h2>{g}</h2></div>
          <div className="list">{ts.map((t) => (
            <div key={t.id} className="hrow" data-testid="task" data-done={t.done ? "1" : "0"}>
              <span className="row">
                <form action={toggleTask}><input type="hidden" name="task" value={t.id} /><input type="hidden" name="done" value={t.done ? "0" : "1"} /><input type="hidden" name="tab" value={tab} />
                  <button className="btn sm" aria-label={t.done ? "Reopen" : "Mark done"} data-testid="toggle-task">{t.done ? "✓" : "○"}</button></form>
                <span><span style={t.done ? { textDecoration: "line-through", color: "var(--mut)" } : undefined}>{t.title}</span>
                  <div className="small mut">{t.owner ? names.get(t.owner) ?? "Assigned" : "Unassigned"}{t.due ? <> · <span style={!t.done && t.due < today ? { color: "var(--red, #e5322d)" } : undefined}>due {fmtDate(t.due)}</span></> : ""}{!m ? ` · ${t.orgs?.name}` : ""}</div></span>
              </span>
              {m && m.org_id === t.org_id && <form action={removeTask}><input type="hidden" name="task" value={t.id} /><input type="hidden" name="tab" value={tab} /><button className="btn sm" data-testid="remove-task">Remove</button></form>}
            </div>
          ))}</div>
        </section>
      ))}
    </Shell>
  );
}
