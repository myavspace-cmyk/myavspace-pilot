import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { flagLines, isUuid, marginBand, money, type Flags } from "@/lib/job-costing";
import { jobAction } from "../actions";
import { jobSession } from "../org";

// One show's job costing: revenue vs cost, crew hours with overtime, outside labor, sub-rentals, other costs, and the
// add-ons crew logged on site (office sets the price and approves, then bills them onto the invoice draft).
type Crew = { offer_id: string; name: string | null; position: string; work_date: string; hours: number | null; hours_status: string | null; planned_hours: number | null;
  rate: { hourly: number | null; day: number | null; min: number | null } | null; pay: number | null; ot_hours: number | null };
type Addon = { id: string; title: string; qty: number; note: string | null; photo_path: string | null; by: string | null; logged_at: string; status: string; unit_price: number | null; decline_reason: string | null };
type Sub = { id: string; vendor: string; items: string; cost: number; po_number: string | null; out_date: string | null; return_date: string | null; status: string };
type CostLine = { id: string; category: string; kind: string; description: string; qty: number; unit_cost: number };
type Show = { event_id: string; name: string; venue: string | null; start_date: string; end_date: string; revenue: number; quote: number; addons_revenue: number;
  labor_actual: number; labor_planned: number; outside_labor: number; subrentals: number; other_actual: number; budget_lines: number; cost: number; profit: number;
  margin: number | null; flags: Flags; crew: Crew[]; outside_invoices: { number: string | null; company: string; total: number; status: string }[];
  subrental_items: Sub[]; cost_items: CostLine[]; addon_items: Addon[]; audit: { at: string; who: string | null; entity: string; action: string }[] };

const ENTITY: Record<string, string> = { job_addons: "Add-on", job_subrentals: "Sub-rental", job_cost_lines: "Cost line", cost_rates: "Pay rate", job_settings: "Settings", job_approvers: "Approvers" };
const when = (t: string) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function JobShow({ params, searchParams }: { params: Promise<{ event: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { event } = await params; if (!isUuid(event)) notFound();
  const { s, org } = await jobSession(); const sp = await searchParams;
  const { data, error } = org ? await s.supabase.rpc("job_show", { p_org: org, p_event: event }) : { data: null, error: { message: "no org" } };
  const shell = (body: React.ReactNode, title = "Job costing") => <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/data" title={title}>{body}</Shell>;
  if (error || !data) return shell(<><Flash msg={sp.msg} err={sp.err} /><div className="empty">This show&apos;s costs are for your company&apos;s job-costing approvers. <Link href="/data">Back to job costing</Link></div></>);
  const x = data as Show;
  // Add-on photos are private; links last 10 minutes.
  const photos = new Map<string, string>();
  await Promise.all(x.addon_items.filter((a) => a.photo_path).map(async (a) => {
    const { data: u } = await s.supabase.storage.from("job-addons").createSignedUrl(a.photo_path!, 600);
    if (u?.signedUrl) photos.set(a.id, u.signedUrl);
  }));
  const fl = flagLines(x.flags); const band = marginBand(x.margin);
  const hidden = (op: string) => <><input type="hidden" name="op" value={op} /><input type="hidden" name="org" value={org!} /><input type="hidden" name="event" value={event} /></>;
  const waiting = x.addon_items.filter((a) => a.status === "submitted");
  const approved = x.addon_items.filter((a) => a.status === "approved");

  return shell(<>
    <div className="head"><div><p className="small"><Link href="/data">← Job costing</Link></p><h1>{x.name}</h1>
      <p className="sub">{x.venue ? `${x.venue} · ` : ""}{fmtDate(x.start_date)}{x.end_date !== x.start_date ? ` – ${fmtDate(x.end_date)}` : ""}</p></div>
      <div className="row"><Link className="btn" href={`/events/${event}`}>Open show</Link></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    <div className="jc-tiles">
      <div className="box jc-tile"><span className="small mut">Revenue</span><b>{money(x.revenue)}</b><span className="small mut">Quote {money(x.quote)} · add-ons {money(x.addons_revenue)}</span></div>
      <div className="box jc-tile"><span className="small mut">Cost so far</span><b>{money(x.cost)}</b><span className="small mut">Planned crew {money(x.labor_planned)}</span></div>
      <div className="box jc-tile"><span className="small mut">Profit</span><b>{money(x.profit)}</b><span className={`jc-band ${band}`}>{x.margin == null ? "No revenue yet" : `${x.margin}% margin`}</span></div>
    </div>
    {fl.length > 0 && <section className="box jc-flags" data-testid="jc-flags"><h2>Needs attention</h2><ul>{fl.map((l) => <li key={l}>{l}</li>)}</ul></section>}

    <section className="box" id="addons"><div className="bh"><h2>Show-site add-ons</h2>
      {approved.length > 0 && <form action={jobAction}>{hidden("bill")}<button className="btn sm pri" data-testid="jc-bill">Add {approved.length} approved to invoice draft</button></form>}</div>
      {!x.addon_items.length ? <p className="small mut">Nothing logged yet. Crew log extras from the show page on their phones.</p> :
      <table className="stack"><thead><tr><th>Add-on</th><th>Logged</th><th className="num">Qty</th><th>Price &amp; status</th></tr></thead><tbody>
        {x.addon_items.map((a) => <tr key={a.id} data-testid="jc-addon">
          <td data-l="Add-on"><b>{a.title}</b>{a.note ? <div className="small mut">{a.note}</div> : null}{photos.get(a.id) ? <a className="small" href={photos.get(a.id)} target="_blank" rel="noreferrer">Photo</a> : null}</td>
          <td data-l="Logged" className="small">{a.by ?? "—"} · {when(a.logged_at)}</td>
          <td data-l="Qty" className="num">{a.qty}</td>
          <td data-l="Price & status">{a.status === "submitted" ? <div className="grid" style={{ gap: 6 }}>
              <form action={jobAction} className="inl">{hidden("decide")}<input type="hidden" name="id" value={a.id} /><input type="hidden" name="answer" value="approve" />
                <label className="f short">Price each<input name="price" type="number" min="0" step="0.01" required data-testid="jc-price" /></label>
                <button className="btn sm ok" data-testid="jc-approve">Approve</button></form>
              <details className="small"><summary style={{ cursor: "pointer" }}>Decline</summary>
                <form action={jobAction} className="inl">{hidden("decide")}<input type="hidden" name="id" value={a.id} /><input type="hidden" name="answer" value="decline" />
                  <label className="f">Reason<input name="reason" required maxLength={400} /></label><button className="btn sm">Decline</button></form></details></div>
            : a.status === "declined" ? <span className="mut">Declined: {a.decline_reason}</span>
            : <span>{money(a.unit_price)} each · <b>{money((a.unit_price ?? 0) * a.qty)}</b> · {a.status === "billed" ? "On invoice" : "Approved, not billed"}</span>}</td>
        </tr>)}</tbody></table>}
      {waiting.length > 0 && <p className="small mut">The person who logged it is told when you approve or decline.</p>}
    </section>

    <section className="box"><div className="bh"><h2>Crew hours</h2><span className="small mut">{money(x.labor_actual)} approved · {money(x.labor_planned)} planned</span></div>
      {!x.crew.length ? <p className="small mut">No confirmed in-house crew on this show.</p> :
      <table className="stack"><thead><tr><th>Crew</th><th>Day</th><th className="num">Hours</th><th className="num">Overtime</th><th className="num">Pay</th></tr></thead><tbody>
        {x.crew.map((c) => <tr key={c.offer_id}>
          <td data-l="Crew"><b>{c.name ?? "Crew"}</b><div className="small mut">{c.position}</div></td><td data-l="Day">{fmtDate(c.work_date)}</td>
          <td data-l="Hours" className="num">{c.hours ?? "—"}{c.hours_status && c.hours_status !== "approved" ? <div className="small mut">{c.hours_status === "submitted" ? "waiting for approval" : c.hours_status}</div> : c.hours == null ? <div className="small mut">planned {c.planned_hours ?? "—"}</div> : null}</td>
          <td data-l="Overtime" className="num">{c.ot_hours ? `${c.ot_hours} h` : "—"}</td>
          <td data-l="Pay" className="num">{c.rate ? money(c.pay) : <Link className="small" href="/data/settings#rates">Add a rate</Link>}</td>
        </tr>)}</tbody></table>}
      <p className="small mut">Hours are approved on the show page. Pay uses your company&apos;s pay rates and overtime rule (<Link href="/data/settings">settings</Link>).</p>
    </section>

    <section className="box"><div className="bh"><h2>Outside labor</h2><span className="small mut">{money(x.outside_labor)}</span></div>
      {!x.outside_invoices.length ? <p className="small mut">No invoices from outside labor companies yet.</p> :
      <ul className="small">{x.outside_invoices.map((i, n) => <li key={n}>{i.company} · {i.number ?? "invoice"} · {money(i.total)} · {i.status}</li>)}</ul>}
    </section>

    <section className="box"><div className="bh"><h2>Sub-rentals</h2><span className="small mut">{money(x.subrentals)}</span></div>
      {x.subrental_items.length > 0 && <table className="stack"><thead><tr><th>Vendor</th><th>Items</th><th>Dates</th><th className="num">Cost</th><th>Status</th></tr></thead><tbody>
        {x.subrental_items.map((r) => <tr key={r.id}><td data-l="Vendor"><b>{r.vendor}</b>{r.po_number ? <div className="small mut">PO {r.po_number}</div> : null}</td><td data-l="Items">{r.items}</td>
          <td data-l="Dates" className="small">{r.out_date ? fmtDate(r.out_date) : "—"} → {r.return_date ? fmtDate(r.return_date) : "—"}</td><td data-l="Cost" className="num">{money(r.cost)}</td>
          <td data-l="Status"><form action={jobAction} className="inl">{hidden("subrental")}<input type="hidden" name="id" value={r.id} />
            {(["vendor", "items", "cost", "po", "out", "return"] as const).map((k) => <input key={k} type="hidden" name={k} value={String({ vendor: r.vendor, items: r.items, cost: r.cost, po: r.po_number ?? "", out: r.out_date ?? "", return: r.return_date ?? "" }[k])} />)}
            <select name="status" defaultValue={r.status}>{["hold", "confirmed", "out", "returned", "cancelled"].map((v) => <option key={v}>{v}</option>)}</select><button className="btn sm">Update</button></form></td></tr>)}
      </tbody></table>}
      <details><summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }}>Add a sub-rental</summary>
        <form action={jobAction} className="inl">{hidden("subrental")}
          <label className="f">Vendor<input name="vendor" required maxLength={120} /></label><label className="f">Items<input name="items" required maxLength={500} /></label>
          <label className="f short">Cost<input name="cost" type="number" min="0" step="0.01" required /></label><label className="f short">PO #<input name="po" maxLength={60} /></label>
          <label className="f short">Out<input name="out" type="date" /></label><label className="f short">Return<input name="return" type="date" /></label>
          <button className="btn sm pri">Add</button></form></details>
    </section>

    <section className="box"><div className="bh"><h2>Other costs</h2><span className="small mut">{money(x.other_actual)} actual{x.budget_lines ? ` · ${money(x.budget_lines)} budgeted` : ""}</span></div>
      {x.cost_items.length > 0 && <ul className="small">{x.cost_items.map((l) => <li key={l.id} className="row">{l.kind === "budget" ? "Budget" : "Actual"} · {l.category} · {l.description} · {l.qty} × {money(l.unit_cost)}
        <form action={jobAction}>{hidden("line_remove")}<input type="hidden" name="id" value={l.id} /><button className="btn sm ghost">Remove</button></form></li>)}</ul>}
      <details><summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }}>Add a cost</summary>
        <form action={jobAction} className="inl">{hidden("line")}
          <label className="f short">Type<select name="kind"><option value="actual">Actual</option><option value="budget">Budget</option></select></label>
          <label className="f short">Category<select name="category">{["transport", "gear", "labor", "subrental", "other"].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="f">Description<input name="description" required maxLength={200} /></label>
          <label className="f short">Qty<input name="qty" type="number" min="0.01" step="0.01" defaultValue={1} /></label>
          <label className="f short">Unit cost<input name="unit_cost" type="number" min="0" step="0.01" required /></label>
          <button className="btn sm pri">Add</button></form></details>
    </section>

    {x.audit.length > 0 && <section className="box"><details><summary><b>Change history</b></summary>
      <ul className="small">{x.audit.map((a, i) => <li key={i}>{when(a.at)} · {a.who ?? "System"} · {ENTITY[a.entity] ?? a.entity} {a.action === "insert" ? "added" : a.action === "update" ? "changed" : "removed"}</li>)}</ul></details></section>}
  </>, x.name);
}
