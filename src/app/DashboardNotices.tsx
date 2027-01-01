import Link from "next/link";
import { markRead, removeNotification } from "./notifications/actions";
import "./dashboard-notices.css";

// Notifications on the dashboard: same place for every workstation, at the top (owner, 2026-12-31). They are no
// longer a menu item; the unread badge sits on Dashboard instead. The full list stays at /notifications.
export type Notice = { id: string; title: string; link: string | null; read_at: string | null; created_at: string };
const SHOWN = 5;
const when = (t: string) => new Date(t).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function DashboardNotices({ items, unread, error }: { items: Notice[]; unread: number | null; error: boolean }) {
  return (
    <section id="dashboard-notifications" className="box sec dn" data-testid="dashboard-notifications" aria-labelledby="dn-h">
      <div className="bh dn-head"><h2 id="dn-h">Notifications</h2>
        {!error && unread != null && unread > 0 && <span className="chip dn-new" data-testid="dn-unread">{unread} new</span>}
        <span className="dn-acts">
          {!error && unread != null && unread > 0 && <form action={markRead}><input type="hidden" name="go" value="/" /><button className="btn sm" data-testid="dn-mark-all">Mark all read</button></form>}
        </span></div>
      {error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your notifications. Refresh the page to try again.</div>
        : items.length === 0 ? <div className="empty">No notifications yet.</div>
        : <div className="dn-list">{items.slice(0, SHOWN).map((n) => (
          <form key={n.id} action={markRead} className={`dn-row${n.read_at ? "" : " dn-unread"}`} data-testid="dn-row">
            <input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value="/" /><input type="hidden" name="go" value={n.link ?? "/notifications"} />
            <button className="dn-open"><span className="dn-title">{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</span><time className="small mut" dateTime={n.created_at}>{when(n.created_at)}</time></button>
            <button className="notif-x" formAction={removeNotification} aria-label={`Delete notification: ${n.title}`} title="Delete" data-testid="dn-delete">×</button>
          </form>))}</div>}
      {!error && items.length > 0 && <Link className="btn sm dn-more" href="/notifications" data-testid="dn-more">More</Link>}
    </section>
  );
}
