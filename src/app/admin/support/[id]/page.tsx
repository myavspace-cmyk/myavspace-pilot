import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { CAT } from "@/lib/memberships";
import { KIND, PRIORITY, STATUS, TARGET, when } from "@/lib/support";
import { moderate, replyTicketAdmin, updateTicket } from "../actions";

type T = { id: string; number: number; kind: string; subject: string; status: string; priority: string; assignee: string | null; target_type: string | null; target_id: string | null;
  target_label: string | null; target_hidden: string | null; target_email: string | null; reports_on_target: number | null; created_at: string;
  requester_name: string | null; requester_email: string | null; requester_category: string | null; requester_tickets: number;
  messages: { by_admin: boolean; internal: boolean; body: string; at: string; author: string | null }[]; events: { at: string; what: string; by: string | null }[] };
const HIDEABLE = ["gig", "job", "class", "post", "org"];
const WHERE: Record<string, string> = { gig: "/gigs", job: "/jobs", class: "/classes", post: "/bulletin", org: "/find-av" };

export default async function TicketAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canMod = !!adm && (adm.role === "super_admin" || adm.permissions.includes("moderation"));
  const [{ data, error }, { data: who }] = await Promise.all([s.supabase.rpc("admin_ticket_get", { p_id: id }), s.supabase.rpc("admin_assignees")]);
  const t = data as T | null;
  const assignees = (who ?? []) as { id: string; email: string }[];
  const here = `/admin/support/${id}`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/support" title="Support & Moderation">
      {error || !t ? <><Flash err={sp.err} /><div className="empty">{error ? "Your admin role doesn't include support or moderation." : "Ticket not found."}</div></> : <>
        <div className="head"><div><h1>{t.subject}</h1><p className="sub">#{t.number} · {KIND[t.kind]} · opened {when(t.created_at)} · <span className={`chip ${STATUS[t.status][1]}`}>{STATUS[t.status][0]}</span>
          {t.priority !== "normal" && <> <span className={`chip ${PRIORITY[t.priority]}`}>{t.priority}</span></>}</p></div>
          <Link className="btn sm" href="/admin/support">Queue</Link></div>
        <Flash msg={sp.msg} err={sp.err} />
        <div className="grid g2" style={{ alignItems: "start" }}>
          <div>
            <div className="thread" data-testid="admin-thread">{t.messages.map((m, i) => <div key={i} className={`msg ${m.internal ? "note" : m.by_admin ? "admin" : ""}`}>
              <div className="meta">{m.internal ? "Internal note · " : ""}{m.author ?? "Member"} · {when(m.at)}</div><p>{m.body}</p></div>)}</div>
            <form action={replyTicketAdmin} className="box sec form" style={{ marginTop: 14 }}><input type="hidden" name="id" value={t.id} />
              <label className="f full">Reply<textarea name="body" rows={5} required maxLength={8000} data-testid="admin-reply" /></label>
              <label className="f">After sending, set status<select name="status" defaultValue="waiting_member"><option value="waiting_member">Waiting for member</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select></label>
              <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="internal" value="1" style={{ width: "auto" }} data-testid="internal-note" /> Internal note only (member can&apos;t see it)</label>
              <div className="row full"><button className="btn pri">Send</button></div></form>
          </div>
          <div>
            <section className="box sec"><h2 style={{ marginTop: 0 }}>From</h2>
              <p style={{ margin: 0 }}><b>{t.requester_name ?? "Deleted account"}</b><br /><span className="small mut">{t.requester_email}{t.requester_category ? ` · ${CAT[t.requester_category] ?? t.requester_category}` : ""} · {t.requester_tickets} request{t.requester_tickets === 1 ? "" : "s"} in total</span></p>
              {t.requester_email && <p className="small"><Link href={`/admin/signups?q=${encodeURIComponent(t.requester_email)}`}>Open their account</Link></p>}
            </section>
            {t.target_type && t.target_type !== "other" && t.target_id && <section className="box sec" data-testid="ticket-target"><h2 style={{ marginTop: 0 }}>About</h2>
              <p style={{ marginTop: 0 }}><b>{t.target_label}</b><br /><span className="small mut">{TARGET[t.target_type]}{t.reports_on_target ? ` · ${t.reports_on_target} report${t.reports_on_target === 1 ? "" : "s"} about it` : ""}{t.target_hidden ? " · hidden" : ""}</span></p>
              {t.target_type === "user" && t.target_email && <p className="small"><Link href={`/admin/signups?q=${encodeURIComponent(t.target_email)}`}>Open this member&apos;s account</Link> to warn, suspend or block.</p>}
              {WHERE[t.target_type] && <p className="small"><Link href={WHERE[t.target_type]}>Where members see it</Link></p>}
              {HIDEABLE.includes(t.target_type) && (canMod ? <form action={moderate} className="form"><input type="hidden" name="type" value={t.target_type} /><input type="hidden" name="target" value={t.target_id} />
                <input type="hidden" name="ticket" value={t.id} /><input type="hidden" name="back" value={here} /><input type="hidden" name="hide" value={t.target_hidden ? "0" : "1"} />
                <label className="f full">{t.target_hidden ? "Why it's OK again" : "Reason (the owner sees this)"}<input name="reason" required minLength={5} maxLength={300} /></label>
                <div className="row full"><button className={`btn sm ${t.target_hidden ? "" : "danger"}`} data-testid="moderate-btn">{t.target_hidden ? "Restore it" : `Hide this ${TARGET[t.target_type]}`}</button></div></form>
                : <p className="small mut">Hiding listings needs the Moderation permission.</p>)}
            </section>}
            <section className="box sec"><h2 style={{ marginTop: 0 }}>Ticket</h2>
              <form action={updateTicket} className="form"><input type="hidden" name="id" value={t.id} />
                <label className="f">Status<select name="status" defaultValue={t.status}>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="f">Priority<select name="priority" defaultValue={t.priority}>{["urgent", "high", "normal", "low"].map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
                <label className="f full">Assigned to<select name="assignee" defaultValue={assignees.find((a) => a.email === t.assignee)?.id ?? ""}><option value="">Nobody</option>{assignees.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select></label>
                <div className="row full"><button className="btn sm">Save</button></div></form>
            </section>
            <section className="box sec"><h2 style={{ marginTop: 0 }}>History</h2>
              <div className="hist">{t.events.map((e, i) => <div key={i}>{when(e.at)} · {e.what}{e.by ? ` · ${e.by}` : ""}</div>)}</div></section>
          </div>
        </div>
      </>}
    </Shell>
  );
}
