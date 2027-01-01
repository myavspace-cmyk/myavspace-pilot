import { cookies } from "next/headers";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { PERM_LABEL, ROLE_LABEL, type AdminPerm } from "@/lib/admin";
import { ackAlert, endSession, inviteAdmin, resetMfa, restoreAdmin, revokeAdmin, revokeInvite, setMember, setMfaRequired, signOutAll } from "./actions";

// MAVS Super Admin: administrators, roles and permissions, MFA, sessions, sign-ins, alerts and the audit log.
type Member = { user_id: string; email: string; name: string | null; role: string; permissions: AdminPerm[]; status: string; verified: boolean;
  last_sign_in: string | null; since: string; revoke_reason: string | null; factors: number; blocked: boolean };
type Invite = { id: string; email: string | null; role: string; created_at: string; expires_at: string; state: string };
type Sess = { id: string; email: string; created_at: string; active_at: string; ip: string | null; agent: string | null; aal: string; admin: boolean; locked: boolean; current: boolean };
type Login = { id: number; at: string; email: string | null; ip: string | null; user_agent: string | null; ok: boolean; reason: string | null };
type Alert = { id: number; at: string; kind: string; email: string | null; detail: string | null; ack_at: string | null };
type Center = { me: string; fresh: boolean; mfa_required: boolean; my_factors: number; members: Member[]; invites: Invite[]; sessions: Sess[]; logins: Login[]; alerts: Alert[] };
type Audit = { id: number; at: string; admin_email: string | null; action: string; target_type: string | null; target_id: string | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; aal: string | null; ip: string | null };

const PERMS: AdminPerm[] = ["accounts", "billing", "content", "support", "advertising", "communications", "moderation", "analytics", "settings"];
const ROLES = Object.keys(ROLE_LABEL);
const ALERT_LABEL: Record<string, string> = { new_device: "New device", password_changed: "Password changed", email_changed: "Sign-in email changed", email_failures: "Emails failing",
  suspicious_login: "Repeated failed sign-ins", admin_added: "Administrator added", mfa_reset: "Authenticator reset", emergency_recovery: "Emergency recovery" };
const at = (iso: string | null) => iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "—";
const device = (ua: string | null) => {
  if (!ua) return "Unknown device";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ua.split(" ")[0];
  const o = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return o ? `${b} on ${o}` : b;
};
// Only changed fields, without bookkeeping columns, for the audit list.
function changes(a: Audit): string {
  const skip = new Set(["updated_at", "created_at", "id"]);
  const b = a.before ?? {}; const n = a.after ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(n)])].filter((k) => !skip.has(k) && JSON.stringify(b[k]) !== JSON.stringify(n[k]));
  const show = (x: unknown) => x === null || x === undefined ? "—" : typeof x === "object" ? JSON.stringify(x) : String(x);
  return keys.slice(0, 6).map((k) => a.before && a.after ? `${k}: ${show(b[k])} → ${show(n[k])}` : `${k}: ${show(a.after ? n[k] : b[k])}`).join(" · ") + (keys.length > 6 ? " …" : "");
}

function Section({ id, icon, title, sub, children, right }: { id: string; icon: string; title: string; sub?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="box sec sc-sec" id={id}>
      <div className="sc-head"><span className="qz-ico sc-ico"><LucideIcon name={icon} size={18} /></span><div style={{ flex: 1, minWidth: 0 }}><h2>{title}</h2>{sub && <p className="small mut" style={{ margin: "2px 0 0" }}>{sub}</p>}</div>{right}</div>
      {children}
    </section>
  );
}

export default async function SecurityCenter({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/security" title="Security Center">
      <div className="head"><div><h1>Security Center</h1><p className="sub">Administrators, access and everything they've done. Only MAVS Super Admins see this page.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const [{ data, error }, { data: audit }] = await Promise.all([
    s.supabase.rpc("admin_security_center"),
    s.supabase.rpc("admin_audit_list", { p_search: sp.q ?? "", p_limit: 150 }),
  ]);
  if (error || !data) return shell(<div className="empty">Only a MAVS Super Admin can open the Security Center.</div>);
  const c = data as Center;
  const link = (await cookies()).get("mavs_invite_link")?.value;
  const [linkEmail, linkUrl] = link ? [link.split("|")[0], link.slice(link.indexOf("|") + 1)] : [null, null];
  const active = c.members.filter((m) => m.status === "active");
  const withMfa = active.filter((m) => m.factors > 0).length;
  const openAlerts = c.alerts.filter((a) => !a.ack_at);
  const failed = c.logins.filter((l) => !l.ok);
  const failed24 = failed.filter((l) => Date.now() - new Date(l.at).getTime() < 864e5).length;
  const reasonInput = (ph: string) => <input name="reason" placeholder={ph} required minLength={3} className="sc-reason" />;

  return shell(<>
    <div className="sc-stats">
      <a href="#admins" className="sc-stat"><LucideIcon name="users" /><b>{active.length}</b><span>Active admins</span></a>
      <a href="#admins" className={`sc-stat ${withMfa < active.length ? "warn" : ""}`}><LucideIcon name="smartphone" /><b>{withMfa}/{active.length}</b><span>Using an authenticator</span></a>
      <a href="#alerts" className={`sc-stat ${openAlerts.length ? "warn" : ""}`}><LucideIcon name="triangle-alert" /><b>{openAlerts.length}</b><span>Open alerts</span></a>
      <a href="#logins" className="sc-stat"><LucideIcon name="ban" /><b>{failed24}</b><span>Failed sign-ins (24 h)</span></a>
    </div>

    <section className="box sec sc-bar">
      <div style={{ flex: 1, minWidth: 220 }}>
        <b>Two-step sign-in for administrators: {c.mfa_required ? <span className="chip green">Required</span> : <span className="chip amber">Not yet required</span>}</b>
        <div className="small mut">{c.mfa_required ? "Every admin signs in with a password and an authenticator code."
          : c.my_factors ? "You have an authenticator. Turn this on to require one for every admin."
          : "Set up your own authenticator first; then you can require it for everyone."}</div>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {!c.my_factors && <a className="qz-btn pri" href="/mavs-admin/setup?next=/admin/security" data-testid="sc-setup-mfa"><LucideIcon name="smartphone" /><span>Set up my authenticator</span></a>}
        {(c.my_factors > 0 || c.mfa_required) && <form action={setMfaRequired}><input type="hidden" name="on" value={c.mfa_required ? "0" : "1"} />
          <button className={`qz-btn ${c.mfa_required ? "" : "pri"}`}><LucideIcon name="shield-check" /><span>{c.mfa_required ? "Stop requiring it" : "Require for all admins"}</span></button></form>}
        <a className="qz-btn" href="#invite"><LucideIcon name="user-plus" /><span>Invite administrator</span></a>
        <form action={signOutAll}><button className="qz-btn" data-testid="sc-signout-all"><LucideIcon name="log-out" /><span>Sign out all my devices</span></button></form>
      </div>
    </section>

    <Section id="admins" icon="users" title="Administrators" sub="Roles set default permissions; tick extra ones per person. Changes, revokes and resets need a sign-in check within the last 10 minutes.">
      <div className="sc-list">
        {c.members.map((m) => {
          const self = m.user_id === c.me;
          return (
            <details key={m.user_id} className="acct" data-testid="sc-admin" data-email={m.email}>
              <summary className="acct-sum">
                <span className="acct-who"><b>{m.name || m.email}{self && " (you)"}</b><span className="small mut" style={{ display: "block" }}>{m.email}</span></span>
                <span className="acct-chips">
                  <span className={`chip ${m.role === "super_admin" ? "purple" : ""}`}>{ROLE_LABEL[m.role] ?? m.role}</span>
                  {m.status !== "active" ? <span className="chip red">Revoked</span> : m.blocked ? <span className="chip red">Blocked</span> : <span className="chip green">Active</span>}
                  {m.factors > 0 ? <span className="chip green">Authenticator on</span> : <span className="chip amber">No authenticator</span>}
                  {!m.verified && <span className="chip red">Email not confirmed</span>}
                </span>
                <span className="small mut acct-date">Last sign-in {at(m.last_sign_in)}</span>
              </summary>
              <div className="acct-body">
                <p className="small" style={{ marginTop: 0 }}>Permissions: {m.permissions.length ? m.permissions.map((p) => (PERM_LABEL[p] ?? p).split(":")[0]).join(", ") : "none"} · Admin since {at(m.since)}
                  {m.revoke_reason && <> · Revoked: {m.revoke_reason}</>}</p>
                {self ? <p className="small mut">Another Super Admin manages your own role, access and authenticator.</p> : m.status !== "active" ? (
                  <form action={restoreAdmin}><input type="hidden" name="user" value={m.user_id} /><button className="btn sm">Restore admin access</button></form>
                ) : (
                  <div className="acct-grid">
                    <div className="acct-panel"><h3>Role and permissions</h3>
                      <form action={setMember} className="grid" style={{ gap: 10 }}><input type="hidden" name="user" value={m.user_id} />
                        <label className="f">Role<select name="role" defaultValue={m.role}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
                        <fieldset className="sc-perms"><legend className="small">Extra permissions</legend>
                          {PERMS.map((p) => <label key={p} className="small"><input type="checkbox" name="perm" value={p} defaultChecked={m.permissions.includes(p)} /> {PERM_LABEL[p]}</label>)}
                        </fieldset>
                        <button className="btn sm pri">Save role</button>
                      </form>
                    </div>
                    <div className="acct-panel"><h3>Sessions and authenticator</h3>
                      <form action={signOutAll} style={{ marginBottom: 12 }}><input type="hidden" name="user" value={m.user_id} /><button className="btn sm">Sign out all their devices</button></form>
                      {m.factors > 0 && <form action={resetMfa} className="row" style={{ gap: 6 }}><input type="hidden" name="user" value={m.user_id} />{reasonInput("Why (e.g. lost phone)")}<button className="btn sm">Reset authenticator</button></form>}
                    </div>
                    <div className="acct-panel"><h3>Revoke access</h3>
                      <p className="small mut" style={{ marginTop: 0 }}>Removes admin rights at once and signs them out everywhere. Their member account stays.</p>
                      <form action={revokeAdmin} className="row" style={{ gap: 6 }}><input type="hidden" name="user" value={m.user_id} />{reasonInput("Reason")}<button className="btn sm danger" data-testid="sc-revoke">Revoke access</button></form>
                    </div>
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </Section>

    <Section id="invite" icon="user-plus" title="Invite administrator" sub="Only Super Admins invite. The person signs in with this email, confirms it, and sets up an authenticator.">
      {linkUrl && <div className="sc-link" role="status"><b>Invite link for {linkEmail}</b> (shown once, expires in 7 days):<input readOnly value={linkUrl} aria-label="Invite link" data-testid="sc-invite-link" /></div>}
      <form action={inviteAdmin} className="form sc-invite">
        <label className="f">Email<input name="email" type="email" required /></label>
        <label className="f">Role<select name="role" defaultValue="account_admin">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
        <fieldset className="sc-perms full"><legend className="small">Extra permissions (optional)</legend>
          {PERMS.map((p) => <label key={p} className="small"><input type="checkbox" name="perm" value={p} /> {PERM_LABEL[p]}</label>)}
        </fieldset>
        <div className="row full"><button className="qz-btn pri"><LucideIcon name="user-plus" /><span>Create invite link</span></button></div>
      </form>
      {c.invites.length > 0 && <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Email</th><th>Role</th><th>Created</th><th>Status</th><th></th></tr></thead><tbody>
        {c.invites.map((i) => <tr key={i.id}><td>{i.email ?? "Owner setup link"}</td><td>{ROLE_LABEL[i.role] ?? i.role}</td><td>{at(i.created_at)}</td>
          <td><span className={`chip ${i.state === "open" ? "blue" : i.state === "accepted" ? "green" : ""}`}>{i.state}</span></td>
          <td>{i.state === "open" && <form action={revokeInvite}><input type="hidden" name="id" value={i.id} /><button className="btn sm">Cancel</button></form>}</td></tr>)}
      </tbody></table></div>}
    </Section>

    <Section id="sessions" icon="monitor" title="Active sessions" sub="Every signed-in device of every administrator. Admin sessions lock after 15 idle minutes and end after 8 hours.">
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Admin</th><th>Device</th><th>Started</th><th>Last active</th><th>Status</th><th></th></tr></thead><tbody>
        {c.sessions.map((x) => <tr key={x.id}><td>{x.email}{x.current && <span className="chip purple" style={{ marginLeft: 6 }}>This device</span>}</td>
          <td>{device(x.agent)}<div className="small mut">{x.ip ?? ""}</div></td><td>{at(x.created_at)}</td><td>{at(x.active_at)}</td>
          <td>{x.admin ? (x.locked ? <span className="chip amber">Admin · locked</span> : <span className="chip green">Admin{x.aal === "aal2" ? " · 2-step" : ""}</span>) : <span className="chip">Member area</span>}</td>
          <td><form action={endSession}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="current" value={x.current ? "1" : "0"} /><button className="btn sm">End</button></form></td></tr>)}
        {!c.sessions.length && <tr><td colSpan={6} className="mut">No active sessions.</td></tr>}
      </tbody></table></div>
    </Section>

    <Section id="alerts" icon="triangle-alert" title="Security alerts" sub="New devices, password changes, repeated failed sign-ins and admin changes. Email alerts start once email sending (Resend) is set up.">
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Alert</th><th>Account</th><th>Details</th><th></th></tr></thead><tbody>
        {c.alerts.map((a) => <tr key={a.id} className={a.ack_at ? "sc-done" : ""}><td>{at(a.at)}</td><td><b>{ALERT_LABEL[a.kind] ?? a.kind}</b></td><td>{a.email ?? "—"}</td><td className="small">{a.detail}</td>
          <td>{a.ack_at ? <span className="small mut">Reviewed</span> : <form action={ackAlert}><input type="hidden" name="id" value={a.id} /><button className="btn sm">Mark reviewed</button></form>}</td></tr>)}
        {!c.alerts.length && <tr><td colSpan={5} className="mut">No alerts.</td></tr>}
      </tbody></table></div>
    </Section>

    <Section id="logins" icon="log-in" title="Admin sign-in history" sub="Successful admin sign-ins and every failed attempt at the admin sign-in page. 5 failures from one address pause sign-in there for 15 minutes.">
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Email</th><th>Result</th><th>Device</th></tr></thead><tbody>
        {c.logins.map((l) => <tr key={l.id}><td>{at(l.at)}</td><td>{l.email ?? "—"}</td>
          <td>{l.ok ? <span className="chip green">Signed in</span> : <span className="chip red">Failed: {l.reason}</span>}</td><td>{device(l.user_agent)}<div className="small mut">{l.ip ?? ""}</div></td></tr>)}
        {!c.logins.length && <tr><td colSpan={4} className="mut">No admin sign-ins yet.</td></tr>}
      </tbody></table></div>
    </Section>

    <Section id="audit" icon="scroll-text" title="Audit log" sub="Every change an administrator makes: who, what, before and after (secrets removed), when, why, and from which session. Records can't be edited or deleted."
      right={<form className="row sc-search" style={{ gap: 6 }} action="/admin/security#audit"><input name="q" defaultValue={sp.q ?? ""} placeholder="Action, admin or record" aria-label="Search the audit log" /><button className="btn sm">Search</button></form>}>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Record</th><th>Change</th><th>Reason</th></tr></thead><tbody>
        {((audit as Audit[] | null) ?? []).map((a) => <tr key={a.id}><td>{at(a.at)}</td><td>{a.admin_email ?? "—"}<div className="small mut">{a.aal === "aal2" ? "2-step" : a.aal ?? ""} {a.ip ?? ""}</div></td>
          <td><code>{a.action}</code></td><td className="small">{a.target_type}<div className="mut">{a.target_id?.slice(0, 13)}</div></td><td className="small sc-change">{changes(a)}</td><td className="small">{a.reason ?? ""}</td></tr>)}
        {!(audit as Audit[] | null)?.length && <tr><td colSpan={6} className="mut">Nothing recorded{sp.q ? " for that search" : " yet"}.</td></tr>}
      </tbody></table></div>
    </Section>

    <Section id="recovery" icon="key-round" title="Recovery" sub="How administrators get back in safely.">
      <ul className="small sc-recovery">
        <li><b>Lost phone or forgot password:</b> another Super Admin resets their authenticator above; a password reset email alone never gets past two-step sign-in.</li>
        <li><b>The last Super Admin can't be removed or demoted</b>, by anyone, so the platform always has an owner.</li>
        <li><b>Emergency (the only Super Admin is locked out):</b> the Supabase project owner runs the break-glass procedure in SECURITY.md from the Supabase dashboard. It's recorded here and raises an alert.</li>
      </ul>
    </Section>
  </>);
}
