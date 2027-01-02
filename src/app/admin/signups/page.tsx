import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { priceText, type Plan } from "@/lib/plans";
import BulkForm from "../BulkForm";
import LucideIcon from "@/app/LucideIcon";
import { markEmailVerified, sendPasswordReset, setApproval, setApprovalRule, setBlocked, setPlan, setSuspended, updateAccount, verifyCompany } from "./actions";

// MyAVSpace admins: every registered account, sorted by category, with approval, access and membership controls.
type Acct = { user_id: string; full_name: string; email: string; phone: string | null; city: string | null; role_title: string | null;
  registered_at: string; last_sign_in_at: string | null; category: string; org_id: string | null; org_name: string | null; org_kind: string | null; org_role: string | null;
  is_admin: boolean; internal_staff: boolean; approval: string; approval_note: string | null; blocked: boolean; blocked_reason: string | null;
  suspended_until: string | null; suspend_reason: string | null; admin_note: string | null;
  payer: string; payer_kind: string; plan: string | null; plan_status: string | null; started_on: string | null; renews_on: string | null; trial_ends: string | null; expires_on: string | null };
type Req = { id: string; kind: string; email: string; full_name: string; company_name: string | null; status: string; created_at: string };

const CATS: [string, string, string][] = [["freelancer", "Freelancers", "wrench"], ["production", "Production Companies", "video"], ["labor", "Labor Providers", "list-checks"],
  ["internal", "Internal Staff", "award"], ["planner", "Event Planners", "presentation"]];
const CAT_LABEL = Object.fromEntries(CATS.map(([k, l]) => [k, l]));
const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : "—";
const dateOnly = (d: string | null) => d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
const accessOf = (a: Acct) => a.blocked ? "blocked" : a.suspended_until ? "suspended" : "active";

export default async function Signups({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canAcct = !!adm?.permissions.includes("accounts"); const canBill = !!adm?.permissions.includes("billing");
  const isAdmin = canAcct || canBill || !!adm?.permissions.includes("support");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/signups" title="Sign-ups">
      <div className="head"><div><h1>Sign-ups</h1><p className="sub">Every registered account, sorted by type. Approval, access and membership are separate: changing one never changes the others.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Your admin role doesn't include accounts.</div>);

  const [{ data, error }, { data: set }, { data: reqs }, { data: catData }, { data: coData }, { data: mailData }] = await Promise.all([
    s.supabase.rpc("admin_accounts"),
    s.supabase.from("pilot_settings").select("key, value").like("key", "approval_%"),
    s.supabase.from("signup_requests").select("id, kind, email, full_name, company_name, status, created_at").order("created_at", { ascending: false }).limit(15),
    s.supabase.rpc("plan_catalog"),
    s.supabase.rpc("admin_companies"),
    s.supabase.rpc("admin_email_status"),
  ]);
  const PLANS = (catData ?? []) as Plan[];
  const companies = new Map(((coData ?? []) as { org_id: string; verified_at: string | null; verify_note: string | null }[]).map((c) => [c.org_id, c]));
  // Only known-unverified accounts are flagged; before the migration is applied nothing shows.
  const unverified = new Set(((mailData ?? []) as { user_id: string; verified: boolean }[]).filter((m) => !m.verified).map((m) => m.user_id));
  const isSuper = adm?.role === "super_admin";
  if (error) return shell(<div className="empty">{error.message}</div>);
  const all = (data ?? []) as Acct[];
  const rules = Object.fromEntries(((set ?? []) as { key: string; value: string }[]).map((r) => [r.key.replace("approval_", ""), r.value]));
  const f = { q: (sp.q ?? "").trim(), cat: sp.cat ?? "", approval: sp.approval ?? "", status: sp.status ?? "", plan: sp.plan ?? "" };
  const rows = all.filter((a) => (!f.cat || a.category === f.cat) && (!f.approval || a.approval === f.approval) && (!f.status || accessOf(a) === f.status)
    && (!f.plan || (f.plan === "none" ? !a.plan : a.plan === f.plan))
    && (!f.q || `${a.full_name} ${a.email} ${a.org_name ?? ""} ${a.city ?? ""}`.toLowerCase().includes(f.q.toLowerCase())));
  const keep = <>{Object.entries(f).map(([k, val]) => val ? <input key={k} type="hidden" name={`keep_${k}`} value={val} /> : null)}</>;
  const pending = all.filter((a) => a.approval === "pending").length;
  const planName = (code: string | null) => PLANS.find((p) => p.code === code)?.name ?? code ?? "No plan";

  return shell(<>
    <section className="box sec" data-testid="signups-settings">
      <div className="qm-bar" style={{ alignItems: "flex-start" }}>
        <div><b>Approval for new accounts</b><div className="small mut">Per account type. Manual means new accounts wait for your approval before they can sign in.{pending ? ` ${pending} waiting now.` : ""}</div></div>
        <div className="row" style={{ gap: 8 }}><a className="qz-btn" href={`/admin/signups/export?${new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, x]) => x)))}`} data-testid="acct-export"><LucideIcon name="external-link" /><span>Export CSV</span></a></div>
      </div>
      <div className="appr-rules">
        {CATS.map(([k, label]) => <form key={k} action={setApprovalRule} className="appr-rule">{keep}<input type="hidden" name="category" value={k} />
          <span className="small"><b>{label}</b></span>
          <span className={`chip ${rules[k] === "manual" ? "amber" : "green"}`}>{rules[k] === "manual" ? "Manual" : "Automatic"}</span>
          {canAcct && <><input type="hidden" name="rule" value={rules[k] === "manual" ? "auto" : "manual"} /><button className="btn sm" data-testid="approval-rule">{rules[k] === "manual" ? "Make automatic" : "Make manual"}</button></>}
        </form>)}
      </div>
    </section>

    <div className="acct-cats" role="list">
      {CATS.map(([k, label, icon]) => { const n = all.filter((a) => a.category === k).length; return (
        <a key={k} role="listitem" className={`acct-cat${f.cat === k ? " on" : ""}`} href={`/admin/signups?${new URLSearchParams(f.cat === k ? {} : { cat: k })}`} data-testid="acct-cat">
          <span className="qz-ico" style={{ width: 36, height: 36 }}><LucideIcon name={icon} size={18} /></span><span><b>{n}</b><span className="small mut" style={{ display: "block" }}>{label}</span></span></a>); })}
    </div>

    <section className="box sec">
      <form className="acct-filters">
        <input name="q" defaultValue={f.q} placeholder="Name, email, company or city" aria-label="Search accounts" />
        <select name="cat" defaultValue={f.cat} aria-label="Category"><option value="">All categories</option>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="approval" defaultValue={f.approval} aria-label="Approval"><option value="">Any approval</option><option value="approved">Approved</option><option value="pending">Pending</option><option value="rejected">Rejected</option></select>
        <select name="status" defaultValue={f.status} aria-label="Account status"><option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="blocked">Blocked</option></select>
        <select name="plan" defaultValue={f.plan} aria-label="Membership plan"><option value="">Any plan</option><option value="none">No plan</option>
          {PLANS.map((p) => <option key={p.code} value={p.code}>{p.name} ({p.acct === "free" ? "freelancer" : p.acct})</option>)}</select>
        <button className="btn sm pri">Filter</button>
        {(f.q || f.cat || f.approval || f.status || f.plan) && <a className="btn sm" href="/admin/signups">Clear</a>}
      </form>
      <p className="small mut" style={{ margin: "8px 0 0" }}>{rows.length} of {all.length} accounts</p>
    </section>

    {canAcct && <section className="box sec"><BulkForm kind="account" filteredIds={rows.filter((a) => a.user_id !== s.user.id && !a.is_admin).map((a) => a.user_id)}
      filterLabel={[f.cat && CAT_LABEL[f.cat], f.approval, f.status, f.plan, f.q && `"${f.q}"`].filter(Boolean).join(", ") || "no filters"}
      total={all.filter((a) => a.user_id !== s.user.id && !a.is_admin).length} back="/admin/signups" /></section>}

    <section className="box sec" data-testid="accounts">
      {rows.length === 0 ? <div className="empty">No accounts match.</div> : rows.map((a) => {
        const access = accessOf(a);
        const acct = a.payer_kind === "org" ? (a.org_kind ?? "free") : "free";
        const plans = PLANS.filter((p) => p.acct === acct && p.status === "active");
        const co = a.org_id ? companies.get(a.org_id) : undefined;
        const self = a.user_id === s.user.id;
        return (
          <details key={a.user_id} id={`a-${a.user_id}`} className="acct" data-testid="account" data-email={a.email}>
            <summary className="acct-sum">
              {canAcct && <input type="checkbox" name="t" value={a.user_id} form="bulk" aria-label={`Select ${a.full_name}`} className="acct-pick" disabled={self || a.is_admin} />}
              <span className="acct-who"><b>{a.full_name}</b>{a.is_admin && <span className="chip purple" style={{ marginLeft: 6 }}>MyAVSpace admin</span>}
                <span className="small mut" style={{ display: "block" }}>{a.email}{a.org_name ? ` · ${a.org_name}${a.org_role === "admin" ? " (admin)" : ""}` : ""}</span></span>
              <span className="acct-chips">
                <span className="chip">{CAT_LABEL[a.category]}</span>
                {unverified.has(a.user_id) && <span className="chip amber" data-testid="acct-unverified">Email not verified</span>}
                {co?.verified_at && <span className="chip blue">Verified company</span>}
                <span className={`chip ${a.approval === "approved" ? "green" : a.approval === "pending" ? "amber" : "red"}`}>{a.approval === "approved" ? "Approved" : a.approval === "pending" ? "Pending" : "Rejected"}</span>
                <span className={`chip ${access === "active" ? "green" : access === "suspended" ? "amber" : "red"}`}>{access === "active" ? "Active" : access === "suspended" ? "Suspended" : "Blocked"}</span>
                <span className={`chip ${a.plan ? "blue" : ""}`}>{a.plan ? `${planName(a.plan)}${a.plan_status && a.plan_status !== "active" ? ` · ${a.plan_status}` : ""}` : "No plan"}</span>
              </span>
              <span className="small mut acct-date">Joined {day(a.registered_at)}</span>
            </summary>
            <div className="acct-body">
              {self && <p className="qm-warn" style={{ margin: "0 0 12px" }}>This is your own admin account. You can edit its details and plan, but not lock yourself out.</p>}
              <div className="acct-grid">
                <div className="acct-panel"><h3>Account</h3>
                  <dl className="acct-dl small">
                    <dt>Registered</dt><dd>{day(a.registered_at)}</dd><dt>Last sign-in</dt><dd>{day(a.last_sign_in_at)}</dd>
                    <dt>Type</dt><dd>{CAT_LABEL[a.category]}{a.org_name ? ` · ${a.org_name}` : ""}</dd></dl>
                  <p className="small" style={{ margin: "0 0 10px" }}><a href={`/admin/signups/activity?user=${a.user_id}`} data-testid="acct-activity">Activity and admin history</a>
                    {a.payer ? <> · <a href={`/admin/memberships/${a.payer}`}>Membership</a></> : null}</p>
                  {unverified.has(a.user_id) && <div className="qm-warn" style={{ margin: "0 0 10px" }}><p className="small" style={{ margin: "0 0 6px" }}>This person hasn&apos;t finished verifying their email, so their company access is off.</p>
                    {isSuper && !self && <form action={markEmailVerified} className="row" style={{ gap: 6, flexWrap: "wrap" }}>{keep}<input type="hidden" name="user" value={a.user_id} />
                      <input name="reason" required minLength={5} placeholder="How you know it's their email" aria-label="How you know it's their email" maxLength={400} style={{ flex: "1 1 160px", minWidth: 0 }} />
                      <button className="btn sm pri" data-testid="acct-mark-verified">Mark as verified</button></form>}</div>}
                  {canAcct && !self && <form action={sendPasswordReset} style={{ marginBottom: 10 }}>{keep}<input type="hidden" name="user" value={a.user_id} />
                    <button className="btn sm" data-testid="acct-reset">Send password reset</button></form>}
                  {a.org_id && canAcct && <form action={verifyCompany} className="row" style={{ gap: 6, marginBottom: 10, flexWrap: "wrap" }}>{keep}
                    <input type="hidden" name="user" value={a.user_id} /><input type="hidden" name="org" value={a.org_id} /><input type="hidden" name="on" value={co?.verified_at ? "0" : "1"} />
                    <span className="small">{co?.verified_at ? <>Company verified {day(co.verified_at)}{co.verify_note ? `: ${co.verify_note}` : ""}</> : "Company not verified"}</span>
                    {!co?.verified_at && <input name="note" placeholder="How it was verified" maxLength={400} style={{ flex: "1 1 160px", minWidth: 0 }} />}
                    <button className="btn sm" data-testid="company-verify">{co?.verified_at ? "Remove verification" : "Mark company verified"}</button></form>}
                  {canAcct ? <form action={updateAccount} className="form">{keep}<input type="hidden" name="user" value={a.user_id} />
                    <label className="f">Full name<input name="full_name" defaultValue={a.full_name} required maxLength={120} /></label>
                    <label className="f">Phone<input name="phone" defaultValue={a.phone ?? ""} maxLength={40} /></label>
                    <label className="f">City<input name="city" defaultValue={a.city ?? ""} maxLength={120} /></label>
                    <label className="f">Role or title<input name="role_title" defaultValue={a.role_title ?? ""} maxLength={120} /></label>
                    {a.org_role === "admin" && <label className="f full">Company name<input name="org_name" defaultValue={a.org_name ?? ""} maxLength={160} /></label>}
                    <label className="f full">Admin note (only admins see it)<textarea name="admin_note" rows={2} maxLength={1000} defaultValue={a.admin_note ?? ""} /></label>
                    <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="internal_staff" value="1" defaultChecked={a.internal_staff} style={{ width: "auto" }} />MyAVSpace internal staff</label>
                    <div className="row full"><button className="btn sm pri">Save account</button><span className="small mut">Email is the sign-in and can&apos;t be changed here.</span></div>
                  </form> : <p className="small mut">View only. {a.admin_note ? `Admin note: ${a.admin_note}` : ""}</p>}</div>

                <div className="acct-panel"><h3>Approval</h3>
                  <p className="small" style={{ marginTop: 0 }}>Now: <b>{a.approval}</b>{a.approval_note ? ` · ${a.approval_note}` : ""}</p>
                  {!self && canAcct && <form action={setApproval} className="form">{keep}<input type="hidden" name="user" value={a.user_id} />
                    <label className="f full">Note (shown to them if rejected)<input name="note" maxLength={400} /></label>
                    <div className="row full" style={{ gap: 6 }}>
                      {a.approval !== "approved" && <button className="btn sm pri" name="approval" value="approved" data-testid="acct-approve">Approve</button>}
                      {a.approval !== "pending" && <button className="btn sm" name="approval" value="pending">Set to pending</button>}
                      {a.approval !== "rejected" && <button className="btn sm" name="approval" value="rejected" data-testid="acct-reject">Reject</button>}
                    </div></form>}
                  <h3 style={{ marginTop: 18 }}>Access</h3>
                  <p className="small" style={{ marginTop: 0 }}>{a.blocked ? <>Blocked{a.blocked_reason ? `: ${a.blocked_reason}` : ""}</> : "Not blocked"} · {a.suspended_until ? <>Suspended until {day(a.suspended_until)}{a.suspend_reason ? `: ${a.suspend_reason}` : ""}</> : "Not suspended"}</p>
                  {!self && canAcct && <>
                    <form action={setBlocked} className="row" style={{ gap: 6, marginBottom: 8 }}>{keep}<input type="hidden" name="user" value={a.user_id} /><input type="hidden" name="on" value={a.blocked ? "0" : "1"} />
                      {!a.blocked && <input name="reason" placeholder="Reason (optional)" maxLength={400} style={{ flex: "1 1 160px", minWidth: 0 }} />}
                      <button className={`btn sm${a.blocked ? " pri" : ""}`} data-testid="acct-block">{a.blocked ? "Unblock" : "Block"}</button></form>
                    {a.suspended_until
                      ? <form action={setSuspended}>{keep}<input type="hidden" name="user" value={a.user_id} /><button className="btn sm pri" data-testid="acct-reactivate">Reactivate now</button></form>
                      : <form action={setSuspended} className="row" style={{ gap: 6 }}>{keep}<input type="hidden" name="user" value={a.user_id} />
                          <label className="small">Suspend until <input name="until" type="date" required style={{ width: "auto" }} /></label>
                          <input name="reason" placeholder="Reason (optional)" maxLength={400} style={{ flex: "1 1 140px", minWidth: 0 }} />
                          <button className="btn sm" data-testid="acct-suspend">Suspend</button></form>}
                    <p className="small mut" style={{ margin: "8px 0 0" }}>Blocked, suspended, pending and rejected accounts are signed out and can&apos;t sign in.</p></>}
                </div>

                <div className="acct-panel"><h3>Membership</h3>
                  <p className="small" style={{ marginTop: 0 }}>{a.payer_kind === "org" ? <>Company plan for <b>{a.org_name}</b>: applies to everyone in it.</> : "Personal plan."}</p>
                  <dl className="acct-dl small">
                    <dt>Plan</dt><dd>{a.plan ? `${planName(a.plan)} · ${priceText(PLANS.find((p) => p.code === a.plan) ?? PLANS[0])}` : "No plan"}</dd>
                    <dt>Status</dt><dd>{a.plan_status ?? "—"}</dd><dt>Started</dt><dd>{dateOnly(a.started_on)}</dd>
                    <dt>Renews</dt><dd>{dateOnly(a.renews_on)}</dd><dt>Trial ends</dt><dd>{dateOnly(a.trial_ends)}</dd><dt>Expires</dt><dd>{dateOnly(a.expires_on)}</dd></dl>
                  {canBill ? <form action={setPlan} className="form">{keep}<input type="hidden" name="user" value={a.user_id} /><input type="hidden" name="payer" value={a.payer} />
                    <label className="f full">Plan<select name="plan" defaultValue={a.plan ?? "none"} data-testid="acct-plan">
                      <option value="none">No plan</option>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}: {priceText(p)}{p.price === 0 && !p.pct ? " (free)" : " (paid)"}</option>)}</select></label>
                    <label className="f">Status<select name="plan_status" defaultValue={a.plan_status ?? "active"}><option value="active">Active</option><option value="trial">Trial</option><option value="canceled">Canceled</option><option value="expired">Expired</option></select></label>
                    <label className="f">Renews on<input name="renews_on" type="date" defaultValue={a.renews_on ?? ""} /></label>
                    <label className="f">Trial ends<input name="trial_ends" type="date" defaultValue={a.trial_ends ?? ""} /></label>
                    <label className="f">Expires on<input name="expires_on" type="date" defaultValue={a.expires_on ?? ""} /></label>
                    <div className="row full"><button className="btn sm pri">Save membership</button><span className="small mut">Billing is off: changing a plan charges nothing.</span></div>
                  </form> : <p className="small mut">Plan changes need the Billing permission.</p>}</div>
              </div>
            </div>
          </details>);
      })}
    </section>

    {((reqs ?? []) as Req[]).length > 0 && (
      <section className="box sec" data-testid="signups-done">
        <div className="bh"><h2>Recent sign-up forms</h2></div>
        <table className="qm-table"><thead><tr><th>Who</th><th>Signed up as</th><th>When</th><th>Result</th></tr></thead><tbody>
          {((reqs ?? []) as Req[]).map((r) => <tr key={r.id}><td>{r.kind === "company" ? `${r.company_name} (${r.full_name})` : r.full_name}<div className="small mut">{r.email}</div></td>
            <td className="small">{r.kind === "company" ? "New company" : r.kind === "join" ? "Joining a company" : "Freelancer"}</td>
            <td className="small">{day(r.created_at)}</td>
            <td><span className={`chip ${r.status === "approved" ? "green" : r.status === "pending" ? "amber" : ""}`}>{r.status === "pending" && r.kind === "join" ? "Waiting for the company" : r.status}</span></td></tr>)}
        </tbody></table>
      </section>)}
  </>);
}
