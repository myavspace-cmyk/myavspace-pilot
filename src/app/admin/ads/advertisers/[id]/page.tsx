import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { day, money } from "@/lib/memberships";
import { MODEL } from "@/lib/ads";
import { advertiserStatus, createInvoice, invoiceStatus, saveAdvertiser, saveAgreement, saveContact } from "../../actions";

type Adv = { id: string; company: string; industry: string | null; website: string | null; billing_email: string | null; status: string; status_reason: string | null; notes: string | null;
  contacts: { id: string; name: string; role: string | null; email: string | null; phone: string | null }[];
  agreements: { id: string; title: string; model: string; rate: number; quantity: number; discount_pct: number; total: number; starts_on: string | null; ends_on: string | null;
    terms: string | null; status: string; signed_on: string | null; package_id: string | null; package: string | null }[];
  invoices: { id: string; number: string; amount: number; issued_on: string | null; due_on: string | null; status: string; paid_on: string | null; payment_ref: string | null; note: string | null; agreement_id: string | null }[];
  campaigns: { id: string; name: string; status: string; live: boolean; stats: { impressions: number; clicks: number; ctr: number } }[] };
type Pkg = { id: string; name: string; model: string; price: number; active: boolean };

function AgreementForm({ a, adv, pkgs }: { a?: Adv["agreements"][number]; adv: string; pkgs: Pkg[] }) {
  return (
    <form action={saveAgreement} className="form"><input type="hidden" name="advertiser" value={adv} />{a && <input type="hidden" name="id" value={a.id} />}
      <label className="f">Title<input name="title" required defaultValue={a?.title} maxLength={120} /></label>
      <label className="f">Package<select name="package" defaultValue={a?.package_id ?? ""}><option value="">Custom</option>{pkgs.map((p) => <option key={p.id} value={p.id}>{p.name} ({money(p.price)})</option>)}</select></label>
      <label className="f">Pricing<select name="model" defaultValue={a?.model ?? "monthly"}>{Object.entries(MODEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="f">Rate ($)<input name="rate" type="number" min={0} step="0.01" defaultValue={a?.rate ?? ""} /></label>
      <label className="f">Quantity (days, weeks, months, thousands of views, clicks…)<input name="quantity" type="number" min={0} step="0.01" defaultValue={a?.quantity ?? 1} /></label>
      <label className="f">Discount (%)<input name="discount" type="number" min={0} max={100} step="0.01" defaultValue={a?.discount_pct ?? 0} /></label>
      <label className="f">Starts<input name="starts_on" type="date" defaultValue={a?.starts_on ?? ""} /></label>
      <label className="f">Ends<input name="ends_on" type="date" defaultValue={a?.ends_on ?? ""} /></label>
      <label className="f">Status<select name="status" defaultValue={a?.status ?? "draft"}><option value="draft">Draft</option><option value="active">Active</option><option value="ended">Ended</option><option value="cancelled">Cancelled</option></select></label>
      <label className="f">Signed on<input name="signed_on" type="date" defaultValue={a?.signed_on ?? ""} /></label>
      <label className="f full">Terms<textarea name="terms" rows={3} defaultValue={a?.terms ?? ""} /></label>
      <div className="row full"><button className="btn sm pri">Save agreement</button></div>
    </form>
  );
}

export default async function AdvertiserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, { data: ads }] = await Promise.all([s.supabase.rpc("admin_advertiser", { p_id: id }), s.supabase.rpc("admin_ads")]);
  const a = data as Adv | null;
  const pkgs = (((ads as { packages?: Pkg[] } | null)?.packages) ?? []).filter((p) => p.active);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/ads" title="Advertiser">
      <div className="head"><div><h1>{a?.company ?? "Advertiser"}</h1><p className="sub">{a ? `${a.industry ?? "Advertiser"} · ${a.status}${a.status_reason ? `: ${a.status_reason}` : ""}` : ""}</p></div>
        <div className="row" style={{ gap: 8 }}>{a && <Link className="qz-btn pri" href={`/admin/ads/campaigns/new?advertiser=${a.id}`}><LucideIcon name="package" /><span>New campaign</span></Link>}<Link className="btn sm" href="/admin/ads">Advertising</Link></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || !a ? <div className="empty">Not available to your admin role.</div> : <>
        <section className="box sec sc-bar">
          <div style={{ flex: 1, minWidth: 220 }}><b>Application: <span className={`chip ${a.status === "approved" ? "green" : a.status === "pending" ? "amber" : "red"}`}>{a.status}</span></b>
            <div className="small mut">Only approved advertisers&apos; campaigns can run. Suspending pauses every running campaign.</div></div>
          <form action={advertiserStatus} className="row" style={{ gap: 6, flexWrap: "wrap" }}><input type="hidden" name="id" value={a.id} />
            <input name="reason" placeholder="Reason (for reject or suspend)" maxLength={300} style={{ flex: "1 1 200px", minWidth: 0 }} />
            {a.status !== "approved" && <button className="btn sm pri" name="status" value="approved" data-testid="advertiser-approve">Approve</button>}
            {a.status === "pending" && <button className="btn sm" name="status" value="rejected">Reject</button>}
            {a.status === "approved" && <button className="btn sm danger" name="status" value="suspended">Suspend</button>}
          </form>
        </section>

        <section className="box sec"><h2 style={{ marginTop: 0 }}>Company</h2>
          <form action={saveAdvertiser} className="form"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value={`/admin/ads/advertisers/${a.id}`} />
            <label className="f">Company<input name="company" required defaultValue={a.company} /></label>
            <label className="f">Industry<input name="industry" defaultValue={a.industry ?? ""} /></label>
            <label className="f">Website<input name="website" type="url" defaultValue={a.website ?? ""} /></label>
            <label className="f">Billing email<input name="billing_email" type="email" defaultValue={a.billing_email ?? ""} /></label>
            <label className="f full">Notes<input name="notes" defaultValue={a.notes ?? ""} maxLength={600} /></label>
            <div className="row full"><button className="btn sm pri">Save</button></div></form>
        </section>

        <section className="box sec" id="contacts"><h2 style={{ marginTop: 0 }}>Contacts</h2>
          {a.contacts.map((c) => <form key={c.id} action={saveContact} className="form ct-row"><input type="hidden" name="advertiser" value={a.id} /><input type="hidden" name="id" value={c.id} />
            <label className="f">Name<input name="name" defaultValue={c.name} required /></label><label className="f">Role<input name="role" defaultValue={c.role ?? ""} /></label>
            <label className="f">Email<input name="email" type="email" defaultValue={c.email ?? ""} /></label><label className="f">Phone<input name="phone" defaultValue={c.phone ?? ""} /></label>
            <div className="row full" style={{ gap: 6 }}><button className="btn sm">Save</button><button className="btn sm" name="remove" value="1">Remove</button></div></form>)}
          <form action={saveContact} className="form ct-row"><input type="hidden" name="advertiser" value={a.id} />
            <label className="f">Name<input name="name" required /></label><label className="f">Role<input name="role" /></label>
            <label className="f">Email<input name="email" type="email" /></label><label className="f">Phone<input name="phone" /></label>
            <div className="row full"><button className="btn sm pri">Add contact</button></div></form>
        </section>

        <section className="box sec" id="agreements"><h2 style={{ marginTop: 0 }}>Agreements</h2>
          {a.agreements.map((g) => <details key={g.id} className="acct"><summary className="acct-sum"><span className="acct-who"><b>{g.title}</b>
            <span className="small mut" style={{ display: "block" }}>{MODEL[g.model]} · {money(g.rate)} × {g.quantity}{Number(g.discount_pct) ? ` − ${g.discount_pct}%` : ""} = <b>{money(g.total)}</b></span></span>
            <span className="acct-chips"><span className={`chip ${g.status === "active" ? "green" : ""}`}>{g.status}</span>{g.starts_on && <span className="chip">{day(g.starts_on)} to {day(g.ends_on)}</span>}</span></summary>
            <div className="acct-body"><AgreementForm a={g} adv={a.id} pkgs={pkgs} /></div></details>)}
          <details className="acct" style={{ marginTop: 8 }}><summary className="acct-sum"><b>New agreement</b></summary><div className="acct-body"><AgreementForm adv={a.id} pkgs={pkgs} /></div></details>
        </section>

        <section className="box sec" id="invoices"><h2 style={{ marginTop: 0 }}>Invoices</h2>
          <p className="small mut" style={{ marginTop: 0 }}>Records only: nothing is charged or emailed automatically. Mark an invoice paid only when the money has arrived (check, bank transfer), with its reference. Paid invoices can&apos;t be reopened.</p>
          <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Invoice</th><th>Amount</th><th>Issued / due</th><th>Status</th><th></th></tr></thead><tbody>
            {a.invoices.map((v) => <tr key={v.id}><td><b>{v.number}</b><div className="small mut">{v.note ?? ""}</div></td><td>{money(v.amount)}</td><td className="small">{day(v.issued_on)} / {day(v.due_on)}</td>
              <td><span className={`chip ${v.status === "paid" ? "green" : v.status === "issued" ? "amber" : ""}`}>{v.status}</span>{v.payment_ref && <div className="small mut">{v.payment_ref} · {day(v.paid_on)}</div>}</td>
              <td>{v.status !== "paid" && v.status !== "void" && <form action={invoiceStatus} className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <input type="hidden" name="id" value={v.id} /><input type="hidden" name="advertiser" value={a.id} />
                {v.status === "draft" && <button className="btn sm" name="status" value="issued">Mark issued</button>}
                <input name="ref" placeholder="Payment reference" maxLength={80} style={{ width: 150 }} /><input name="paid_on" type="date" aria-label="Paid on" style={{ width: "auto" }} />
                <button className="btn sm" name="status" value="paid">Record payment</button><button className="btn sm" name="status" value="void">Void</button></form>}</td></tr>)}
            {!a.invoices.length && <tr><td colSpan={5} className="mut">No invoices.</td></tr>}
          </tbody></table></div>
          <form action={createInvoice} className="form" style={{ marginTop: 10 }}><input type="hidden" name="advertiser" value={a.id} />
            <label className="f">Agreement<select name="agreement"><option value="">None</option>{a.agreements.map((g) => <option key={g.id} value={g.id}>{g.title} ({money(g.total)})</option>)}</select></label>
            <label className="f">Amount ($)<input name="amount" type="number" min={0.01} step="0.01" required /></label>
            <label className="f">Issue date<input name="issued_on" type="date" /></label><label className="f">Due date<input name="due_on" type="date" /></label>
            <label className="f full">Note<input name="note" maxLength={200} /></label>
            <div className="row full"><button className="btn sm pri">Create invoice</button></div></form>
        </section>

        <section className="box sec"><h2 style={{ marginTop: 0 }}>Campaigns</h2>
          <ul className="small">{a.campaigns.map((c) => <li key={c.id}><Link href={`/admin/ads/campaigns/${c.id}`}>{c.name}</Link> · {c.live ? "running" : c.status} · {c.stats.impressions} views, {c.stats.clicks} clicks ({c.stats.ctr}%)</li>)}
            {!a.campaigns.length && <li className="mut">None yet.</li>}</ul>
        </section>
      </>}
    </Shell>
  );
}
