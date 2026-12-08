import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { KIND, PRIORITY, STATUS, when } from "@/lib/support";

// Support & Moderation queue: help requests, reports, disputes, appeals and feedback. Urgent and high first, then oldest.
type T = { id: string; number: number; kind: string; subject: string; status: string; priority: string; target_label: string | null; created_at: string; updated_at: string;
  requester: string | null; assignee_id: string | null; assignee: string | null; waiting_on_us: boolean };
const VIEWS: [string, string][] = [["active", "Needs attention"], ["mine", "Assigned to me"], ["unassigned", "Unassigned"], ["waiting_member", "Waiting for member"], ["done", "Resolved & closed"], ["all", "All"]];

export default async function SupportQueue({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_tickets");
  const d = (data ?? { tickets: [], me: "" }) as { tickets: T[]; me: string };
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "active";
  const kind = sp.kind && KIND[sp.kind] ? sp.kind : "";
  const active = (t: T) => ["open", "in_progress"].includes(t.status);
  const list = d.tickets.filter((t) => (!kind || t.kind === kind) && (view === "all" ? true : view === "active" ? active(t) : view === "mine" ? t.assignee_id === d.me && !["resolved", "closed"].includes(t.status)
    : view === "unassigned" ? !t.assignee_id && !["resolved", "closed"].includes(t.status) : view === "done" ? ["resolved", "closed"].includes(t.status) : t.status === view));
  const count = (k: string) => d.tickets.filter((t) => k === "active" ? active(t) : k === "mine" ? t.assignee_id === d.me && !["resolved", "closed"].includes(t.status)
    : k === "unassigned" ? !t.assignee_id && !["resolved", "closed"].includes(t.status) : k === "done" ? ["resolved", "closed"].includes(t.status) : k === "all" ? true : t.status === k).length;
  const q = (o: Record<string, string>) => `/admin/support?${new URLSearchParams({ view, ...(kind ? { kind } : {}), ...o })}`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/support" title="Support & Moderation">
      <div className="head"><div><h1>Support &amp; Moderation</h1><p className="sub">Requests, reports, disputes and appeals from members. Reports and appeals start as high priority.</p></div>
        <Link className="btn sm" href="/admin/marketplace">Marketplace listings</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include support or moderation.</div> : <>
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 8 }}>{VIEWS.map(([k, l]) => <Link key={k} className={`chip ${view === k ? "blue" : ""}`} href={q({ view: k })}>{l} ({count(k)})</Link>)}</div>
        <div className="row small" style={{ gap: 6, flexWrap: "wrap", marginBottom: 12 }}><span className="mut">Type:</span>
          <Link className={`chip ${!kind ? "blue" : ""}`} href={`/admin/support?view=${view}`}>Any</Link>
          {Object.entries(KIND).map(([k, l]) => <Link key={k} className={`chip ${kind === k ? "blue" : ""}`} href={`/admin/support?view=${view}&kind=${k}`}>{l}</Link>)}</div>
        <section className="box sec">{!list.length ? <div className="empty">Nothing here.</div> : list.map((t) => {
          const [sl, sc] = STATUS[t.status];
          return <Link key={t.id} href={`/admin/support/${t.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="ticket-row">
            <span className="acct-who">{t.waiting_on_us ? <b>{t.subject}</b> : t.subject}<span className="small mut" style={{ display: "block" }}>#{t.number} · {KIND[t.kind]} · {t.requester ?? "Deleted account"}{t.target_label ? ` · ${t.target_label}` : ""}</span></span>
            <span className="acct-chips">{t.priority !== "normal" && <span className={`chip ${PRIORITY[t.priority]}`}>{t.priority}</span>}<span className={`chip ${sc}`}>{sl}</span>
              <span className="chip">{t.assignee ? t.assignee.split("@")[0] : "Unassigned"}</span></span>
            <span className="small mut acct-date">{when(t.created_at)}</span></Link>;
        })}</section>
      </>}
    </Shell>
  );
}
