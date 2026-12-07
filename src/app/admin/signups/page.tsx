import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/env";
import { decideSignup } from "./actions";

// MyAVSpace admins: approve new companies and freelancers. (Coworkers joining a company are approved by that company.)
type Req = { id: string; kind: string; email: string; full_name: string; phone: string | null; city: string | null; company_name: string | null;
  company_kind: string | null; note: string | null; status: string; decline_reason: string | null; created_at: string; decided_at: string | null };
const CK: Record<string, string> = { planner: "Event planner", production: "AV production company", labor: "Labor / crew company" };

export default async function Signups({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("is_pilot_admin");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/signups" title="Sign-ups">
      <div className="head"><div><h1>Sign-ups</h1><p className="sub">New companies and freelancers asking to use MyAVSpace. Share {SITE_URL}/signup to invite requests.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Only MyAVSpace admins review sign-ups.</div>);
  const { data } = await s.supabase.from("signup_requests").select("id, kind, email, full_name, phone, city, company_name, company_kind, note, status, decline_reason, created_at, decided_at")
    .order("created_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Req[];
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending").slice(0, 30);
  return shell(<>
    <section className="box sec" data-testid="signups-pending">
      <div className="bh"><h2>Waiting for you</h2><span className="chip amber">{pending.length}</span></div>
      {pending.length === 0 ? <div className="empty">Nothing waiting. New companies and freelancers join on their own.</div> : pending.map((r) => (
        <div key={r.id} className="box flat" style={{ marginBottom: 10 }} data-testid="signup-row" data-email={r.email}>
          <div className="hrow" style={{ border: 0, padding: 0 }}>
            <span><b>{r.kind === "company" ? r.company_name : r.full_name}</b> <span className="chip">{r.kind === "company" ? CK[r.company_kind ?? ""] ?? "Company" : "Freelancer"}</span></span>
            <span className="small mut">{fmtDate(r.created_at.slice(0, 10))}</span></div>
          <div className="small" style={{ marginTop: 4 }}>{r.kind === "company" && <>{r.full_name} · </>}{r.email}{r.phone ? ` · ${r.phone}` : ""}{r.city ? ` · ${r.city}` : ""}</div>
          {r.note && <p className="small mut" style={{ margin: "4px 0 0" }}>{r.note}</p>}
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <form action={decideSignup}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="1" /><input type="hidden" name="email" value={r.email} />
              <button className="btn sm pri" data-testid="signup-approve">{r.kind === "company" ? "Approve and create company" : "Approve"}</button></form>
            <details><summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="signup-decline-open">Decline</summary>
              <form action={decideSignup} className="inl"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="0" />
                <label className="f">Reason (kept here, not sent)<input name="reason" maxLength={400} /></label><button className="btn sm" data-testid="signup-decline">Decline</button></form></details>
          </div>
        </div>))}
      <p className="small mut" style={{ margin: "8px 0 0" }}>Approving creates the company (for company sign-ups) and lets that email sign in. Until custom email is set up, sign-in links may be slow or limited, so tell them they&apos;re approved yourself.</p>
    </section>
    {done.length > 0 && (
      <section className="box sec" data-testid="signups-done">
        <div className="bh"><h2>Recent sign-ups</h2></div>
        <table className="stack"><thead><tr><th>Who</th><th>Type</th><th>Decision</th></tr></thead><tbody>
          {done.map((r) => <tr key={r.id}><td data-l="Who">{r.kind === "company" ? `${r.company_name} (${r.full_name})` : r.full_name}<div className="small mut">{r.email}</div></td>
            <td data-l="Type">{r.kind === "company" ? "Company" : "Freelancer"}</td>
            <td data-l="Decision"><span className={`chip ${r.status === "approved" ? "green" : ""}`}>{r.status}</span>{r.decline_reason && <div className="small mut">{r.decline_reason}</div>}</td></tr>)}
        </tbody></table>
      </section>)}
  </>);
}
