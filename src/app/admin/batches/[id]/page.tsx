import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { actionLabel, describeParams } from "@/lib/batch";
import { approveBatch, cancelBatch, submitBatch } from "../actions";

type Row = { id: string; name: string | null; ok: boolean; error?: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null; monthly_before?: number; monthly_after?: number };
type Batch = { id: string; kind: string; action: string; params: Record<string, unknown>; selection: string | null; target_count: number; all_members: boolean;
  reason: string; effective_on: string | null; needs_approval: boolean; status: string; created_at: string; created_by: string; me: string;
  created_by_email: string | null; approved_by_email: string | null; finished_at: string | null; ok_count: number | null; fail_count: number | null;
  preview: { rows: Row[]; ok: number; fail: number; monthly_before: number; monthly_after: number; increases: number; decreases: number } | null; results: Row[] | null };

const money = (n: number | undefined | null) => `$${Number(n ?? 0).toFixed(2)}`;
const day = (d: string | null) => d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
const STATUS: Record<string, [string, string]> = { draft: ["amber", "Preview: not applied"], awaiting_approval: ["amber", "Waiting for a second admin"], scheduled: ["blue", "Scheduled"],
  queued: ["blue", "Starting"], running: ["blue", "Running"], done: ["green", "Done"], cancelled: ["", "Cancelled"] };

// A short "before → after" for the fields that changed.
function diff(kind: string, b: Record<string, unknown> | null | undefined, a: Record<string, unknown> | null | undefined): string {
  const keys = kind === "membership"
    ? ["plan", "status", "billing_interval", "locked_price", "comp_until", "trial_ends", "discount_pct", "discount_amount", "discount_until", "fee_waiver_until", "auto_renew", "renews_on", "expires_on", "price_locked"]
    : ["approval", "blocked", "suspended_until"];
  const s = (x: unknown) => (x === null || x === undefined || x === "" ? "—" : String(x).slice(0, 16));
  const out = keys.filter((k) => JSON.stringify(b?.[k] ?? null) !== JSON.stringify(a?.[k] ?? null)).map((k) => `${k.replace(/_/g, " ")}: ${s(b?.[k])} → ${s(a?.[k])}`);
  return out.join(" · ") || "No visible change";
}

export default async function BatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_batch_get", { p_id: id });
  const b = data as Batch | null;
  const back = b?.kind === "membership" ? "/admin/memberships" : "/admin/signups";
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active={back} title="Review change">
      <div className="head"><div><h1>{b ? actionLabel(b.kind, b.action) : "Change"}</h1>
        <p className="sub">{b ? `${b.kind === "membership" ? "Membership" : "Account"} change for ${b.target_count} account${b.target_count === 1 ? "" : "s"} · ${b.selection ?? ""}` : ""}</p></div>
        <a className="btn sm" href={back}>Back</a></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  if (error || !b) return shell(<div className="empty">This change isn&apos;t available to your admin role.</div>);
  const [tone, label] = STATUS[b.status] ?? ["", b.status];
  const rows = b.status === "done" ? (b.results ?? []) : (b.preview?.rows ?? []);
  const p = b.preview;
  const mine = b.created_by === b.me;
  const delta = p ? p.monthly_after - p.monthly_before : 0;
  return shell(<>
    <section className="box sec bt-sum" data-testid="batch-summary">
      <div className="bt-grid">
        <div><span className="small mut">Status</span><b><span className={`chip ${tone}`}>{label}</span></b></div>
        <div><span className="small mut">Accounts</span><b>{b.target_count}</b></div>
        <div><span className="small mut">{b.status === "done" ? "Changed / failed" : "Will change / can't"}</span><b>{b.status === "done" ? `${b.ok_count} / ${b.fail_count}` : `${p?.ok ?? 0} / ${p?.fail ?? 0}`}</b></div>
        <div><span className="small mut">Effective</span><b>{b.effective_on ? day(b.effective_on) : "Immediately"}</b></div>
      </div>
      <p className="small" style={{ margin: "10px 0 0" }}><b>Details:</b> {describeParams(b.params) || "none"} · <b>Reason:</b> {b.reason} · Prepared by {b.created_by_email ?? "—"}
        {b.approved_by_email && <> · Approved by {b.approved_by_email}</>}</p>
      {b.kind === "membership" && p && (
        <div className="bt-impact small" data-testid="billing-impact">
          <LucideIcon name="circle-check" size={16} />
          <span><b>Billing impact (records only, billing is off):</b> monthly total {money(p.monthly_before)} → {money(p.monthly_after)}
            ({delta >= 0 ? "+" : "−"}{money(Math.abs(delta))}/month). {p.increases} pay more, {p.decreases} pay less. Nothing is charged and no payment is marked paid.</span>
        </div>)}
    </section>

    {b.status === "draft" && mine && (
      <section className="box sec bt-confirm">
        <form action={submitBatch} className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <input type="hidden" name="id" value={b.id} />
          <label className="f" style={{ minWidth: 220 }}>Type {b.target_count} to confirm<input name="confirm" inputMode="numeric" required autoComplete="off" data-testid="batch-confirm" /></label>
          <button className="qz-btn pri" data-testid="batch-submit"><LucideIcon name="circle-check" /><span>{b.needs_approval ? "Send for approval" : b.effective_on ? "Schedule change" : "Apply change"}</span></button>
          <span className="small mut">{b.needs_approval ? "Over 25 accounts (or all members): a second admin has to approve." : "Runs once. Accounts that can't take the change are skipped and listed."}</span>
        </form>
        <form action={cancelBatch} style={{ marginTop: 10 }}><input type="hidden" name="id" value={b.id} /><button className="btn sm">Discard</button></form>
      </section>)}
    {b.status === "awaiting_approval" && (
      <section className="box sec bt-confirm">
        {mine ? <p className="small" style={{ margin: 0 }}>Waiting for another administrator with the same permission to approve.</p> : (
          <form action={approveBatch} className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <input type="hidden" name="id" value={b.id} />
            <label className="f" style={{ minWidth: 220 }}>Type {b.target_count} to approve<input name="confirm" inputMode="numeric" required autoComplete="off" /></label>
            <button className="qz-btn pri"><LucideIcon name="circle-check" /><span>Approve and apply</span></button>
          </form>)}
        <form action={cancelBatch} style={{ marginTop: 10 }}><input type="hidden" name="id" value={b.id} /><button className="btn sm">Cancel this change</button></form>
      </section>)}
    {b.status === "scheduled" && (
      <section className="box sec bt-confirm"><p className="small" style={{ marginTop: 0 }}>Runs automatically on {day(b.effective_on)}.</p>
        <form action={cancelBatch}><input type="hidden" name="id" value={b.id} /><button className="btn sm">Cancel this change</button></form></section>)}

    <section className="box sec">
      <h2 style={{ marginTop: 0 }}>{b.status === "done" ? "Results" : "Preview of every account"}</h2>
      <div className="sc-scroll"><table className="sc-table" data-testid="batch-rows"><thead><tr><th>Account</th><th>{b.status === "done" ? "Result" : "Before → after"}</th>{b.kind === "membership" && <th>Monthly</th>}</tr></thead><tbody>
        {rows.map((r) => <tr key={r.id} className={r.ok ? "" : "bt-fail"}>
          <td>{r.name ?? r.id.slice(0, 8)}</td>
          <td className="small">{r.ok ? (b.status === "done" ? <span className="chip green">Changed</span> : diff(b.kind, r.before, r.after)) : <span className="bt-err"><span className="chip red">Skipped</span> {r.error}</span>}</td>
          {b.kind === "membership" && <td className="small">{money(r.monthly_before)} → {money(r.monthly_after)}</td>}</tr>)}
      </tbody></table></div>
    </section>
  </>);
}
