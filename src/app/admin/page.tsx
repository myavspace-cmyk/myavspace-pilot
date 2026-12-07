import Shell from "@/app/Shell";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";

// MAVS Admin overview: live numbers from the database. Nothing here is estimated; sections without data say so.
type O = { accounts: number; by_category: Record<string, number> | null; new_7: number; new_30: number; active_7: number; pending: number; blocked: number; suspended: number;
  companies: number; companies_verified: number; plans: { plan: string; status: string; n: number }[] | null; mrr_records: number; events: number; gigs_open: number;
  gigs_total: number; jobs_total: number; quiz_attempts: number; quiz_passed: number; verified_techs: number; open_alerts: number; awaiting_approval: number;
  scheduled: number; suggestions_open: number };
const CAT: [string, string][] = [["freelancer", "Freelancers"], ["production", "Production Companies"], ["labor", "Labor Providers"], ["planner", "Event Planners"], ["internal", "Internal Staff"]];

function Stat({ icon, n, label, href, warn }: { icon: string; n: string | number; label: string; href?: string; warn?: boolean }) {
  const inner = <><LucideIcon name={icon} /><b>{n}</b><span>{label}</span></>;
  return href ? <a className={`sc-stat${warn ? " warn" : ""}`} href={href}>{inner}</a> : <div className={`sc-stat${warn ? " warn" : ""}`}>{inner}</div>;
}

export default async function AdminOverview() {
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_overview");
  const o = data as O | null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin" title="MAVS Admin">
      <div className="head"><div><h1>MAVS Admin</h1><p className="sub">Platform Management Center. Live figures from the pilot database.</p></div></div>
      {error || !o ? <div className="empty">Sign in to the MAVS Admin area to see the overview.</div> : <>
        {(o.pending > 0 || o.awaiting_approval > 0 || o.open_alerts > 0) && (
          <section className="box sec adm-attn" data-testid="admin-attention">
            <b><LucideIcon name="triangle-alert" size={16} /> Needs attention</b>
            <ul className="small">
              {o.pending > 0 && <li><a href="/admin/signups?approval=pending">{o.pending} account{o.pending === 1 ? "" : "s"} waiting for approval</a></li>}
              {o.awaiting_approval > 0 && <li><a href="/admin/memberships#history">{o.awaiting_approval} bulk change{o.awaiting_approval === 1 ? "" : "s"} waiting for a second admin</a></li>}
              {o.open_alerts > 0 && <li><a href="/admin/security#alerts">{o.open_alerts} open security alert{o.open_alerts === 1 ? "" : "s"}</a></li>}
            </ul>
          </section>)}
        <div className="sc-stats">
          <Stat icon="users" n={o.accounts} label="Registered accounts" href="/admin/signups" />
          <Stat icon="user-plus" n={`${o.new_7} / ${o.new_30}`} label="New sign-ups (7 / 30 days)" />
          <Stat icon="log-in" n={o.active_7} label="Signed in, last 7 days" />
          <Stat icon="ban" n={o.blocked + o.suspended} label="Blocked or suspended" href="/admin/signups?status=blocked" warn={o.blocked + o.suspended > 0} />
        </div>
        <div className="adm-ov-grid">
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Accounts by type</h2>
            <table className="sc-table"><tbody>{CAT.map(([k, l]) => <tr key={k}><td><a href={`/admin/signups?cat=${k}`}>{l}</a></td><td style={{ textAlign: "right" }}><b>{o.by_category?.[k] ?? 0}</b></td></tr>)}
              <tr><td>Companies verified</td><td style={{ textAlign: "right" }}>{o.companies_verified} of {o.companies}</td></tr></tbody></table></section>
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Memberships</h2>
            {o.plans?.length ? <table className="sc-table"><tbody>{o.plans.map((p, i) => <tr key={i}><td>{p.plan}</td><td><span className="chip">{p.status}</span></td><td style={{ textAlign: "right" }}><b>{p.n}</b></td></tr>)}</tbody></table>
              : <p className="small mut">No plans chosen yet.</p>}
            <p className="small mut" style={{ marginBottom: 0 }}>Recorded monthly total ${Number(o.mrr_records).toFixed(2)}. Billing is off, so this isn&apos;t revenue collected.{o.scheduled ? ` ${o.scheduled} scheduled change${o.scheduled === 1 ? "" : "s"}.` : ""}</p></section>
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Activity</h2>
            <table className="sc-table"><tbody>
              <tr><td>Events</td><td style={{ textAlign: "right" }}><b>{o.events}</b></td></tr>
              <tr><td>Gigs (open / total)</td><td style={{ textAlign: "right" }}><b>{o.gigs_open} / {o.gigs_total}</b></td></tr>
              <tr><td>Jobs posted</td><td style={{ textAlign: "right" }}><b>{o.jobs_total}</b></td></tr>
              <tr><td>Quiz attempts (passed)</td><td style={{ textAlign: "right" }}><b>{o.quiz_attempts} ({o.quiz_passed})</b></td></tr>
              <tr><td>Verified technicians</td><td style={{ textAlign: "right" }}><b>{o.verified_techs}</b></td></tr>
              <tr><td>App suggestions</td><td style={{ textAlign: "right" }}><b>{o.suggestions_open}</b></td></tr>
            </tbody></table></section>
        </div>
      </>}
    </Shell>
  );
}
