import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { MEMBERSHIP_ACTIONS, actionLabel, describeParams } from "@/lib/batch";
import { CAT, day, money, perks, type Payer } from "@/lib/memberships";
import { singleMembership } from "../actions";
import SingleAction from "./SingleAction";

type Hist = { at: string; by: string | null; action: string; reason: string | null; plan_before: string | null; plan_after: string | null;
  status_before: string | null; status_after: string | null; price_before: string | null; price_after: string | null };
type Charge = { id: string; on_date: string; descr: string; amount: number };
type Pending = { id: string; action: string; status: string; effective_on: string | null; params: Record<string, unknown> };
type Plan = { code: string; acct: string; name: string; annual_price: number | null; status: string; price: number; pct: number };

const at = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export default async function PayerPage({ params, searchParams }: { params: Promise<{ payer: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { payer } = await params; const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const [{ data: list, error }, { data: h }, { data: planData }] = await Promise.all([
    s.supabase.rpc("admin_memberships"), s.supabase.rpc("admin_membership_history", { p_payer: payer }), s.supabase.rpc("plan_catalog"),
  ]);
  const p = ((list ?? []) as Payer[]).find((x) => x.payer === payer);
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/memberships" title="Membership">
      <div className="head"><div><h1>{p?.name ?? "Membership"}</h1><p className="sub">{p ? `${CAT[p.category] ?? p.category}${p.email ? ` · ${p.email}` : ""}` : ""}</p></div>
        <a className="btn sm" href="/admin/memberships">All memberships</a></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  if (error || !p) return shell(<div className="empty">Account not found, or your admin role doesn&apos;t include memberships.</div>);
  const hist = (h ?? {}) as { history: Hist[]; charges: Charge[]; pending: Pending[] };
  const acct = p.payer_kind === "org" ? p.category : "free";
  const plans = ((planData ?? []) as Plan[]).filter((x) => x.acct === acct && x.status === "active");
  const canBill = !!adm?.permissions.includes("billing");
  return shell(<>
    <section className="box sec">
      <div className="bt-grid">
        <div><span className="small mut">Plan</span><b>{p.plan_name ?? "No plan"}{p.interval === "year" ? " (annual)" : ""}</b></div>
        <div><span className="small mut">Status</span><b>{p.status ?? "—"}</b></div>
        <div><span className="small mut">Price</span><b>{p.locked_price !== null ? `${money(p.locked_price)}/${p.interval === "year" ? "year" : "month"}` : "—"}</b></div>
        <div><span className="small mut">Pays now (monthly)</span><b>{money(p.monthly)}</b></div>
      </div>
      <p className="small" style={{ margin: "10px 0 0" }}>{[...perks(p), p.trial_ends ? `Trial ends ${day(p.trial_ends)}` : "", p.renews_on ? `Renews ${day(p.renews_on)}` : "",
        p.auto_renew === false ? "Auto-renew off" : "", p.expires_on ? `Expires ${day(p.expires_on)}` : ""].filter(Boolean).join(" · ") || "No perks or dates set."}</p>
      {p.payer_kind === "org" && <p className="small mut" style={{ margin: "6px 0 0" }}>Company plan: covers all {p.members} members.</p>}
    </section>

    {hist.pending.length > 0 && <section className="box sec"><h2 style={{ marginTop: 0 }}>Pending changes</h2>
      <ul className="small">{hist.pending.map((x) => <li key={x.id}><a href={`/admin/batches/${x.id}`}>{actionLabel("membership", x.action)}</a> · {x.status.replace("_", " ")}{x.effective_on ? ` · ${day(x.effective_on)}` : ""} · {describeParams(x.params)}</li>)}</ul></section>}

    {canBill && <section className="box sec">
      <h2 style={{ marginTop: 0 }}><LucideIcon name="wrench" size={18} /> Change this membership</h2>
      <SingleAction payer={payer} actions={MEMBERSHIP_ACTIONS} plans={plans.map((x) => ({ code: x.code, name: x.name, acct: x.acct, annual: x.annual_price !== null }))} action={singleMembership} />
    </section>}

    <section className="box sec"><h2 style={{ marginTop: 0 }}>Membership history</h2>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Change</th><th>Plan</th><th>Status</th><th>Price</th><th>By</th><th>Reason</th></tr></thead><tbody>
        {hist.history.map((x, i) => <tr key={i}><td>{at(x.at)}</td><td>{x.action.startsWith("member.") ? "Member chose a plan" : actionLabel("membership", x.action)}</td>
          <td className="small">{x.plan_before ?? "—"} → {x.plan_after ?? "—"}</td><td className="small">{x.status_before ?? "—"} → {x.status_after ?? "—"}</td>
          <td className="small">{x.price_before ? money(x.price_before) : "—"} → {x.price_after ? money(x.price_after) : "—"}</td><td className="small">{x.by ?? "member"}</td><td className="small">{x.reason ?? ""}</td></tr>)}
        {!hist.history.length && <tr><td colSpan={7} className="mut">No changes recorded yet.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="box sec"><h2 style={{ marginTop: 0 }}>Payment history (sandbox)</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Billing is off. These are simulated lines from plan choices; none were charged, and nothing here can be marked paid.</p>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Date</th><th>Description</th><th>Amount</th></tr></thead><tbody>
        {hist.charges.map((c) => <tr key={c.id}><td>{day(c.on_date)}</td><td>{c.descr}</td><td>{money(c.amount)}</td></tr>)}
        {!hist.charges.length && <tr><td colSpan={3} className="mut">No lines.</td></tr>}
      </tbody></table></div>
    </section>
  </>);
}
