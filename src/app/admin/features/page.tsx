import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { CAT } from "@/lib/memberships";
import { emergency, maintenance, saveFeature } from "./actions";

// Feature Management: switch features on, off or to beta; target account types, plans, markets and a % rollout; test accounts;
// emergency shutdown; maintenance mode. The server checks every page visit and the database checks every write.
type Flag = { key: string; name: string; description: string | null; routes: string[]; status: string; emergency_off: boolean; categories: string[]; plans: string[];
  markets: string[]; rollout_pct: number; starts_at: string | null; ends_at: string | null; off_message: string | null; updated_at: string;
  allow: { email: string }[] | null; block: { email: string }[] | null };
type Plan = { code: string; name: string; acct: string; status: string };
const local = (d: string | null) => (d ? new Date(d).toISOString().slice(0, 16) : "");
const STATUS: Record<string, [string, string]> = { on: ["On", "green"], beta: ["Beta: test accounts and staff only", "amber"], off: ["Off", ""] };

export default async function Features({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/features" title="Feature Management">
      <div className="head"><div><h1>Feature Management</h1><p className="sub">Turn features on or off, try them with test accounts first, roll them out gradually, or shut one off fast if something breaks.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const [{ data, error }, { data: planData }] = await Promise.all([s.supabase.rpc("admin_features"), s.supabase.rpc("plan_catalog")]);
  if (error) return shell(<div className="empty">Your admin role doesn&apos;t include platform settings.</div>);
  const { flags, maintenance: m } = data as { flags: Flag[]; maintenance: { on: boolean; message: string; until: string | null } };
  const plans = ((planData ?? []) as Plan[]).filter((p) => p.status !== "draft");
  return shell(<>
    <section className={`box sec ${m.on ? "flash err" : ""}`} data-testid="maintenance-card" style={{ display: "block" }}>
      <h2 style={{ marginTop: 0 }}><LucideIcon name="wrench" size={16} /> Maintenance mode: {m.on ? "ON" : "off"}</h2>
      <p className="small mut">While it&apos;s on, members see a maintenance page. MAVS Admins can still sign in and work. Public legal pages stay up.</p>
      <form action={maintenance} className="form">
        <input type="hidden" name="on" value={m.on ? "0" : "1"} />
        <label className="f full">Message members see<textarea name="message" rows={2} maxLength={500} defaultValue={m.message} /></label>
        <label className="f">Expected back (optional, e.g. &quot;9 PM ET&quot;)<input name="until" maxLength={40} defaultValue={m.until ?? ""} /></label>
        <div className="row full"><button className={`btn sm ${m.on ? "pri" : "danger"}`} data-testid="maintenance-toggle">{m.on ? "Turn maintenance off" : "Turn maintenance on"}</button>
          <a className="btn sm" href="/maintenance" target="_blank">Preview page</a></div>
      </form>
    </section>
    <section className="box sec">
      <div className="feat-grid">{flags.map((f) => {
        const [label, color] = f.emergency_off ? ["Emergency off", "red"] : STATUS[f.status];
        const targeted = f.categories.length || f.plans.length || f.markets.length || f.rollout_pct < 100 || f.starts_at || f.ends_at;
        return (
          <details key={f.key} className={`acct ${f.status === "off" || f.emergency_off ? "feat-off" : ""}`} data-testid="feature-row">
            <summary className="acct-sum">
              <span className="acct-who"><b>{f.name}</b><span className="small mut" style={{ display: "block" }}>{f.description}{f.routes.length ? ` · ${f.routes.join(", ")}` : ""}</span></span>
              <span className="acct-chips"><span className={`chip ${color}`}>{label}</span>{targeted ? <span className="chip blue">Targeted</span> : null}
                {f.rollout_pct < 100 && <span className="chip">{f.rollout_pct}% rollout</span>}{f.allow?.length ? <span className="chip">{f.allow.length} test account{f.allow.length === 1 ? "" : "s"}</span> : null}</span>
            </summary>
            <div className="acct-body">
              <form action={emergency} className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
                <input type="hidden" name="key" value={f.key} /><input type="hidden" name="name" value={f.name} /><input type="hidden" name="off" value={f.emergency_off ? "0" : "1"} />
                <input name="reason" required minLength={3} placeholder={f.emergency_off ? "Why it's safe to turn back on" : "Reason for emergency shutdown"} style={{ flex: "1 1 220px" }} />
                <button className={`btn sm ${f.emergency_off ? "" : "danger"}`}>{f.emergency_off ? "Lift emergency shutdown" : "Emergency off for everyone"}</button>
              </form>
              <form action={saveFeature} className="form">
                <input type="hidden" name="key" value={f.key} /><input type="hidden" name="name" value={f.name} />
                <label className="f">Status<select name="status" defaultValue={f.status}><option value="on">On</option><option value="beta">Beta: test accounts and staff only</option><option value="off">Off</option></select></label>
                <label className="f">Rollout (% of eligible members)<input name="rollout" type="number" min={0} max={100} defaultValue={f.rollout_pct} /></label>
                <label className="f">Starts (optional)<input name="starts_at" type="datetime-local" defaultValue={local(f.starts_at)} /></label>
                <label className="f">Ends (optional)<input name="ends_at" type="datetime-local" defaultValue={local(f.ends_at)} /></label>
                <fieldset className="sc-perms full"><legend className="small">Account types (none ticked = everyone)</legend>
                  {Object.entries(CAT).filter(([k]) => k !== "internal").map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="cats" value={k} defaultChecked={f.categories.includes(k)} /> {l}</label>)}</fieldset>
                <fieldset className="sc-perms full"><legend className="small">Plans (none ticked = any plan)</legend>
                  {plans.map((p) => <label key={p.code} className="small"><input type="checkbox" name="plans" value={p.code} defaultChecked={f.plans.includes(p.code)} /> {p.name}</label>)}</fieldset>
                <label className="f">Markets (cities, one per line; blank = everywhere)<textarea name="markets" rows={2} defaultValue={f.markets.join("\n")} /></label>
                <label className="f">Message when it&apos;s off for someone<input name="off_message" maxLength={300} defaultValue={f.off_message ?? ""} placeholder="It's turned off or not part of your account yet." /></label>
                <label className="f">Test accounts: always on (emails, one per line)<textarea name="allow" rows={2} defaultValue={(f.allow ?? []).map((u) => u.email).join("\n")} /></label>
                <label className="f">Blocked accounts: always off (emails, one per line)<textarea name="block" rows={2} defaultValue={(f.block ?? []).map((u) => u.email).join("\n")} /></label>
                <div className="row full"><button className="btn sm pri" data-testid="feature-save">Save {f.name}</button>
                  <span className="small mut">Saving asks you to confirm it&apos;s you if you signed in more than 10 minutes ago. Emergency off never does.</span></div>
              </form>
            </div>
          </details>);
      })}</div>
    </section>
  </>);
}
