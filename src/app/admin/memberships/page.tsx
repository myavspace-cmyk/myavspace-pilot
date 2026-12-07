import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { actionLabel } from "@/lib/batch";
import BulkForm from "../BulkForm";
import { CAT, day, money, perks, type Payer } from "@/lib/memberships";

// Memberships & Plans: every paying account (companies and individual members), with individual and bulk changes.
type Plan = { code: string; acct: string; name: string; annual_price: number | null; status: string };
type BatchRow = { id: string; action: string; count: number; status: string; reason: string; effective_on: string | null; created_at: string; by: string | null; ok: number | null; fail: number | null };

export default async function Memberships({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canBill = !!adm?.permissions.includes("billing");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/memberships" title="Memberships">
      <div className="head"><div><h1>Memberships</h1><p className="sub">Every paying account: plan, price, trials, discounts and perks. Billing is off, so changes are records only.</p></div>
        <div className="row" style={{ gap: 8 }}><a className="qz-btn" href="/admin/plans"><LucideIcon name="package" /><span>Plans &amp; pricing</span></a><a className="qz-btn" href="/admin/promos"><LucideIcon name="award" /><span>Promo codes</span></a></div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const [{ data, error }, { data: planData }, { data: batches }] = await Promise.all([
    s.supabase.rpc("admin_memberships"), s.supabase.rpc("plan_catalog"), s.supabase.rpc("admin_batches_list", { p_kind: "membership" }),
  ]);
  if (error) return shell(<div className="empty">Your admin role doesn&apos;t include memberships.</div>);
  const all = (data ?? []) as Payer[];
  const plans = ((planData ?? []) as Plan[]).filter((p) => p.status !== "draft");
  const f = { q: (sp.q ?? "").trim().toLowerCase(), cat: sp.cat ?? "", plan: sp.plan ?? "", status: sp.status ?? "" };
  const shown = all.filter((p) => (!f.cat || p.category === f.cat) && (!f.plan || (f.plan === "none" ? !p.plan : p.plan === f.plan))
    && (!f.status || (p.status ?? "none") === f.status) && (!f.q || `${p.name} ${p.email ?? ""} ${p.city ?? ""}`.toLowerCase().includes(f.q)));
  const label = [f.cat && CAT[f.cat], f.plan && (plans.find((p) => p.code === f.plan)?.name ?? f.plan), f.status, f.q && `"${f.q}"`].filter(Boolean).join(", ") || "no filters";
  const total = shown.reduce((a, p) => a + Number(p.monthly), 0);
  return shell(<>
    <section className="box sec">
      <form className="acct-filters" data-testid="mem-filters">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Name, email or city" aria-label="Search" />
        <select name="cat" defaultValue={f.cat} aria-label="Category"><option value="">All categories</option>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="plan" defaultValue={f.plan} aria-label="Plan"><option value="">Any plan</option><option value="none">No plan</option>{plans.map((p) => <option key={p.code} value={p.code}>{p.name} ({p.acct === "free" ? "freelancer" : p.acct})</option>)}</select>
        <select name="status" defaultValue={f.status} aria-label="Status"><option value="">Any status</option>{["active", "trial", "paused", "canceled", "expired", "none"].map((x) => <option key={x} value={x}>{x === "none" ? "No plan" : x}</option>)}</select>
        <button className="btn sm pri">Filter</button>
      </form>
    </section>
    {canBill && <section className="box sec"><BulkForm kind="membership" filteredIds={shown.map((p) => p.payer)} filterLabel={label} total={all.length} back="/admin/memberships"
      plans={plans.filter((p) => p.status === "active").map((p) => ({ code: p.code, name: p.name, acct: p.acct, annual: p.annual_price !== null }))} /></section>}
    <section className="box sec">
      <div className="bh"><h2>{shown.length} account{shown.length === 1 ? "" : "s"}</h2><span className="small mut">Recorded monthly total {money(total)}</span></div>
      <div className="sc-scroll"><table className="sc-table" data-testid="mem-table"><thead><tr>{canBill && <th aria-label="Select"></th>}<th>Account</th><th>Plan</th><th>Status</th><th>Monthly</th><th>Perks and dates</th><th></th></tr></thead><tbody>
        {shown.map((p) => <tr key={p.payer} data-testid="mem-row">
          {canBill && <td><input type="checkbox" name="t" value={p.payer} form="bulk" aria-label={`Select ${p.name}`} style={{ width: "auto" }} /></td>}
          <td><b>{p.name}</b><div className="small mut">{CAT[p.category] ?? p.category}{p.payer_kind === "org" ? ` · ${p.members} member${p.members === 1 ? "" : "s"}` : ""}{p.verified ? " · Verified company" : ""}</div></td>
          <td>{p.plan_name ?? <span className="mut">No plan</span>}{p.interval === "year" && <div className="small mut">Annual</div>}</td>
          <td>{p.status ? <span className={`chip ${p.status === "active" ? "green" : p.status === "trial" ? "blue" : p.status === "paused" ? "amber" : ""}`}>{p.status}</span> : "—"}
            {p.scheduled > 0 && <div className="small mut">{p.scheduled} pending change{p.scheduled === 1 ? "" : "s"}</div>}</td>
          <td>{money(p.monthly)}</td>
          <td className="small">{[...perks(p), p.trial_ends && p.status === "trial" ? `Trial to ${day(p.trial_ends)}` : "", p.renews_on ? `Renews ${day(p.renews_on)}${p.auto_renew === false ? " (off)" : ""}` : ""].filter(Boolean).join(" · ") || "—"}</td>
          <td><a className="btn sm" href={`/admin/memberships/${p.payer}`}>Manage</a></td></tr>)}
        {!shown.length && <tr><td colSpan={7} className="mut">No accounts match.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="box sec" id="history">
      <h2 style={{ marginTop: 0 }}>Recent membership changes</h2>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Change</th><th>Accounts</th><th>Status</th><th>By</th><th>Reason</th></tr></thead><tbody>
        {((batches ?? []) as BatchRow[]).map((b) => <tr key={b.id}><td>{day(b.created_at)}</td><td><a href={`/admin/batches/${b.id}`}>{actionLabel("membership", b.action)}</a></td>
          <td>{b.count}{b.status === "done" ? ` (${b.ok} ok, ${b.fail} skipped)` : ""}</td><td><span className="chip">{b.status.replace("_", " ")}</span>{b.effective_on && <div className="small mut">{day(b.effective_on)}</div>}</td>
          <td className="small">{b.by}</td><td className="small">{b.reason}</td></tr>)}
        {!(batches as BatchRow[] | null)?.length && <tr><td colSpan={6} className="mut">No changes yet.</td></tr>}
      </tbody></table></div>
    </section>
  </>);
}
