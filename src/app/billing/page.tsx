import Link from "next/link";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import { requireUser } from "@/lib/session";

type Row = { id: string; number: string; kind: string; total: number; status: string; due_date: string | null; event_id: string; events: { name: string } | null };

export default async function Billing() {
  const s = await requireUser();
  const { data } = await s.supabase.from("invoices").select("id, number, kind, total, status, due_date, event_id, events(name)").neq("status", "void").order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as unknown as Row[];
  const open = rows.filter((r) => r.status === "sent").reduce((a, r) => a + Number(r.total), 0);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/billing" title="Billing">
      <div className="head"><div><h1>Billing</h1><p className="sub">Invoices across your shows</p></div></div>
      <div className="sim-note">Live billing is turned off for the pilot. No cards are charged, no payouts are sent, and no invoices are emailed. &quot;Paid&quot; records a payment made outside the app.</div>
      <section className="box" style={{ marginTop: 16 }}>
        <div className="bh"><h2>Invoices</h2>{rows.length > 0 && <span className="small mut">Open: <b>{money(open)}</b></span>}</div>
        {rows.length === 0 ? <div className="empty">No invoices yet. Production companies build quotes and invoices from each show.</div> : (
          <table className="stack" data-testid="billing-invoices"><thead><tr><th>Invoice</th><th>Show</th><th>Type</th><th>Due</th><th className="num">Total</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} data-testid="billing-row"><td data-l="Invoice"><Link href={`/events/${r.event_id}/money`}><b>{r.number}</b></Link></td><td data-l="Show">{r.events?.name}</td><td data-l="Type">{r.kind}</td><td data-l="Due">{r.due_date ? fmtDate(r.due_date) : "—"}</td><td data-l="Total" className="num">{money(r.total)}</td><td data-l="Status"><Chip s={r.status === "paid" ? "approved" : r.status} label={r.status === "paid" ? "recorded paid" : r.status} /></td></tr>
            ))}</tbody></table>
        )}
      </section>
    </Shell>
  );
}
