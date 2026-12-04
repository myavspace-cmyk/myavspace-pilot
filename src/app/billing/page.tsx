import Link from "next/link";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import CrewInvoice, { type CrewInv } from "@/app/invoices/CrewInvoice";
import { markCrewPaid } from "@/app/invoices/actions";

type Row = { id: string; number: string; kind: string; total: number; status: string; due_date: string | null; event_id: string; events: { name: string } | null };

export default async function Billing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  // Crew invoices: an outside labor company's members, or a production company's admins and labor coordinators
  // (in-house freelancers bill the production company directly).
  const outside = s.memberships.find((m) => m.orgs?.kind === "labor");
  const prod = outside ? undefined : s.memberships.find((m) => m.orgs?.kind === "production");
  const prodHandles = prod ? (await s.supabase.rpc("handles_crew", { p_org: prod.org_id })).data === true : false;
  const labor = outside ?? (prodHandles ? prod : undefined);
  const canPay = outside ? outside.role === "admin" : prodHandles;
  const { data } = await s.supabase.from("invoices").select("id, number, kind, total, status, due_date, event_id, events(name)").neq("status", "void").order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as unknown as Row[];
  const crew = labor ? ((await s.supabase.from("crew_invoices").select("id, number, user_id, lines, total, notes, status, paid_note, created_at, paid_at").eq("labor_org", labor.org_id).neq("status", "void").order("created_at", { ascending: false })).data ?? []) as unknown as (CrewInv & { user_id: string })[] : [];
  const { data: senders } = labor && crew.length ? await s.supabase.rpc("crew_invoice_senders", { p_org: labor.org_id }) : { data: [] };
  const sname = new Map(((senders ?? []) as { user_id: string; full_name: string }[]).map((p) => [p.user_id, p.full_name]));
  const open = rows.filter((r) => r.status === "sent").reduce((a, r) => a + Number(r.total), 0);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/billing" title="Billing">
      <div className="head"><div><h1>Billing</h1><p className="sub">Invoices across your shows</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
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
      {labor && (
        <section className="box sec" data-testid="crew-invoices">
          <div className="bh"><h2>Crew invoices</h2>{crew.length > 0 && <span className="small mut">Open: <b>{money(crew.filter((c) => c.status === "sent").reduce((a, c) => a + Number(c.total), 0))}</b></span>}</div>
          {crew.length === 0 ? <div className="empty">{prod ? "No crew invoices yet. Your in-house freelancers bill you here once you approve their hours. Team members on payroll don't send invoices." : "No crew invoices yet. Freelancers bill you here once you approve their hours."}</div> : (
            <div className="list">{crew.map((c) => (
              <CrewInvoice key={c.id} inv={c} who={`from ${sname.get(c.user_id) ?? "crew"}`}>
                {c.status === "sent" && canPay && (
                  <form action={markCrewPaid} className="inl" style={{ marginTop: 6 }}><input type="hidden" name="invoice" value={c.id} />
                    <input name="note" maxLength={200} placeholder="Payment note, e.g. ACH 12/03" data-testid="paid-note" />
                    <button className="btn sm pri" data-testid="mark-crew-paid">Record paid</button></form>
                )}
              </CrewInvoice>
            ))}</div>
          )}
        </section>
      )}
    </Shell>
  );
}
