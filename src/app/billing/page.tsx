import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { orgFinanceAccess } from "@/lib/finance-access";
import CrewInvoice, { type CrewInv } from "@/app/invoices/CrewInvoice";
import { markCrewPaid } from "@/app/invoices/actions";
import LaborInvoice, { type LaborInv } from "./LaborInvoice";
import { payLaborInvoice, saveBillRate, voidLaborInvoice } from "./labor-actions";
import { denyInhouseTech } from "@/lib/office-guard";
import InvoiceGlance, { type GlanceCard } from "@/app/invoices/InvoiceGlance";
import { summarize } from "@/lib/invoice-glance";
import { canUse } from "@/lib/client-doc";

type Row = { id: string; number: string; kind: string; total: number; status: string; due_date: string | null; paid_at?: string | null; event_id: string; events: { name: string } | null };

export default async function Billing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  // Crew invoices: an outside labor company's members, or a production company's admins and labor coordinators
  // (in-house freelancers bill the production company directly).
  const outside = s.memberships.find((m) => m.orgs?.kind === "labor");
  const prod = outside ? undefined : s.memberships.find((m) => m.orgs?.kind === "production");
  const prodHandles = prod ? (await s.supabase.rpc("handles_crew", { p_org: prod.org_id })).data === true : false;
  const labor = outside ?? (prodHandles ? prod : undefined);
  const canPay = outside ? outside.role === "admin" : prodHandles;
  // Client invoices: never shown from shows run by a production company where this person is an in-house technician
  // (dual-role people keep the invoices of their other roles, e.g. as a planner). Fails closed.
  const techAt = new Set<string>();
  for (const m of s.memberships.filter((x) => x.orgs?.kind === "production")) { const a = await orgFinanceAccess(s.supabase, m.org_id); if (!a.read) techAt.add(m.org_id); }
  const { data, error: invErr } = await s.supabase.from("invoices").select("id, number, kind, total, status, due_date, paid_at, event_id, events(name, production_org)").neq("status", "void").order("created_at", { ascending: false }).limit(100);
  const rows = ((data ?? []) as unknown as (Row & { events: { name: string; production_org?: string } | null })[]).filter((r) => !r.events?.production_org || !techAt.has(r.events.production_org));
  const crewQ = labor ? await s.supabase.from("crew_invoices").select("id, number, user_id, lines, total, notes, status, paid_note, created_at, paid_at").eq("labor_org", labor.org_id).neq("status", "void").order("created_at", { ascending: false }) : { data: [], error: null };
  const crewErr = !!crewQ.error;
  const crew = (crewQ.data ?? []) as unknown as (CrewInv & { user_id: string })[];
  const { data: senders } = labor && crew.length ? await s.supabase.rpc("crew_invoice_senders", { p_org: labor.org_id }) : { data: [] };
  const sname = new Map(((senders ?? []) as { user_id: string; full_name: string }[]).map((p) => [p.user_id, p.full_name]));
  const open = rows.filter((r) => r.status === "sent").reduce((a, r) => a + Number(r.total), 0);
  // Labor invoices: outside labor companies bill production companies for approved hours.
  type Rate = { id: string; position: string; rate: number; min_hours: number | null };
  const LI_COLS = "id, number, event_id, total, status, notes, due_date, created_at, paid_note, paid_at, lines, events(name)";
  const prodMem = s.memberships.find((m) => m.orgs?.kind === "production");
  const prodCoord = prodMem ? (await s.supabase.rpc("is_labor_coordinator", { p_org: prodMem.org_id })).data === true : false;
  const [rateRes, sentRes, toPayRes] = await Promise.all([
    outside ? s.supabase.from("labor_bill_rates").select("id, position, rate, min_hours").eq("labor_org", outside.org_id).is("removed_at", null).order("position") : Promise.resolve({ data: [] }),
    outside ? s.supabase.from("labor_invoices").select(LI_COLS).eq("labor_org", outside.org_id).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    prodMem && prodCoord ? s.supabase.from("labor_invoices").select(LI_COLS).eq("production_org", prodMem.org_id).neq("status", "void").order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
  ]);
  const rates = (rateRes.data ?? []) as Rate[];
  const laborSent = (sentRes.data ?? []) as unknown as LaborInv[];
  const toPay = (toPayRes.data ?? []) as unknown as (LaborInv & { labor_org?: string })[];
  const laborAdmin = outside?.role === "admin";
  // At a glance (owner request): money to collect (invoices this company issued) and money to pay (invoices addressed
  // to it) are summarized separately, from the rows already loaded above. Read-only; every section below is unchanged.
  const myProd = new Set(s.memberships.filter((m) => m.orgs?.kind === "production").map((m) => m.org_id));
  const issued = rows.filter((r) => !!r.events?.production_org && myProd.has(r.events.production_org));
  const addressed = rows.filter((r) => !(r.events?.production_org && myProd.has(r.events.production_org)));
  const collect = summarize([...issued, ...laborSent]);
  const pay = summarize([...addressed, ...crew, ...toPay]);
  const hasCollect = myProd.size > 0 || !!outside;
  const collectHref = myProd.size > 0 ? "/billing#client-invoices" : "/billing#labor-sent";
  const payHref = toPay.length ? "/billing#labor-to-pay" : crew.length ? "/billing#crew-invoices" : "/billing#client-invoices";
  const glanceCards: GlanceCard[] = [
    ...(hasCollect ? [
      { key: "overdue", label: "Overdue to collect", tally: { count: collect.overdue.count + collect.stale.count, total: Math.round((collect.overdue.total + collect.stale.total) * 100) / 100 }, href: collectHref, tone: "danger" as const },
      { key: "due-soon", label: "Due in the next 30 days", tally: collect.dueSoon, href: collectHref },
      { key: "collected", label: "Collected, last 30 days", tally: collect.paid30, href: collectHref, tone: "good" as const },
    ] : []),
    ...(pay.open.count || addressed.length || crew.length || toPay.length ? [
      { key: "to-pay", label: "To pay", tally: pay.open, href: payHref },
      { key: "overdue-pay", label: "Overdue to pay", tally: { count: pay.overdue.count + pay.stale.count, total: Math.round((pay.overdue.total + pay.stale.total) * 100) / 100 }, href: payHref, tone: "danger" as const },
    ] : []),
  ];
  // New client and labor invoices are made from a show's billing page, so "New invoice" starts at the shows list.
  const glanceCreate = hasCollect ? { label: "New invoice", href: "/events" } : undefined;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="Billing">
      <div className="head"><div><h1>Billing</h1><p className="sub">Invoices across your shows</p></div>
        {s.memberships.some((m) => m.role === "admin" && canUse(m.orgs?.kind)) && <Link className="btn" href="/billing/quotes" data-testid="client-docs-link">Client quotes &amp; invoices</Link>}</div>
      <Flash msg={sp.msg} err={sp.err} />
      <InvoiceGlance cards={glanceCards} create={glanceCreate} />
      <div className="sim-note">Live billing is turned off for the pilot. No cards are charged, no payouts are sent, and no invoices are emailed. &quot;Paid&quot; records a payment made outside the app.</div>
      <section className="box" style={{ marginTop: 16 }} id="client-invoices">
        <div className="bh"><h2>Invoices</h2>{rows.length > 0 && <span className="small mut">Open: <b>{money(open)}</b></span>}</div>
        {invErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load invoices. Refresh the page to try again.</div> : rows.length === 0 ? <div className="empty">No invoices yet. Production companies build quotes and invoices from each show.</div> : (
          <table className="stack" data-testid="billing-invoices"><thead><tr><th>Invoice</th><th>Show</th><th>Type</th><th>Due</th><th className="num">Total</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} data-testid="billing-row"><td data-l="Invoice"><Link href={`/events/${r.event_id}/money`}><b>{r.number}</b></Link></td><td data-l="Show">{r.events?.name}</td><td data-l="Type">{r.kind}</td><td data-l="Due">{r.due_date ? fmtDate(r.due_date) : "—"}</td><td data-l="Total" className="num">{money(r.total)}</td><td data-l="Status"><Chip s={r.status === "paid" ? "approved" : r.status} label={r.status === "paid" ? "recorded paid" : r.status} /></td></tr>
            ))}</tbody></table>
        )}
      </section>
      {labor && (
        <section className="box sec" data-testid="crew-invoices" id="crew-invoices">
          <div className="bh"><h2>Crew invoices</h2>{crew.length > 0 && <span className="small mut">Open: <b>{money(crew.filter((c) => c.status === "sent").reduce((a, c) => a + Number(c.total), 0))}</b></span>}</div>
          {crewErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load crew invoices. Refresh the page to try again.</div> : crew.length === 0 ? <div className="empty">{prod ? "No crew invoices yet. Your in-house freelancers bill you here once you approve their hours. Team members on payroll don't send invoices." : "No crew invoices yet. Freelancers bill you here once you approve their hours."}</div> : (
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
      {prodMem && prodCoord && (
        <section className="box sec" data-testid="labor-to-pay" id="labor-to-pay">
          <div className="bh"><h2>Labor company invoices</h2>{toPay.length > 0 && <span className="small mut">Open: <b>{money(toPay.filter((c) => c.status === "sent").reduce((a, c) => a + Number(c.total), 0))}</b></span>}</div>
          {toPay.length === 0 ? <div className="empty">No invoices from outside labor companies yet. They bill you here from approved hours.</div> : toPay.map((c) => (
            <LaborInvoice key={c.id} inv={c} who="from the labor company">
              {c.status === "sent" && (
                <form action={payLaborInvoice} className="inl" style={{ marginTop: 6 }}><input type="hidden" name="invoice" value={c.id} />
                  <input name="note" maxLength={200} placeholder="Payment note, e.g. ACH 12/03" aria-label={`Payment note for ${c.number}`} />
                  <button className="btn sm pri" data-testid="pay-labor-invoice">Record paid</button></form>)}
            </LaborInvoice>))}
        </section>
      )}
      {outside && (
        <section className="box sec" data-testid="bill-rates">
          <div className="bh"><h2>Bill rates</h2><span className="small mut">What {outside.orgs.name} charges production companies. Only your company sees this.</span></div>
          {rates.length === 0 && <div className="empty">No bill rates yet. Add a rate per position; invoices fill in from them.</div>}
          {rates.length > 0 && <table className="stack"><thead><tr><th>Position</th><th>Rate / hour</th><th>Minimum hours</th>{laborAdmin && <th></th>}</tr></thead><tbody>
            {rates.map((r) => laborAdmin ? (
              <tr key={r.id} data-testid="bill-rate-row"><td data-l="Position"><b>{r.position}</b></td>
                <td data-l="Rate / hour" colSpan={3}><form action={saveBillRate} className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <input type="hidden" name="org" value={outside.org_id} /><input type="hidden" name="position" value={r.position} />
                  <input name="rate" type="number" min="0" step="0.01" defaultValue={r.rate} aria-label={`Rate for ${r.position}`} style={{ width: 100 }} />
                  <input name="min" type="number" min="0" max="24" step="0.5" defaultValue={r.min_hours ?? ""} placeholder="none" aria-label={`Minimum hours for ${r.position}`} style={{ width: 90 }} />
                  <button className="btn sm">Save</button><span className="small mut">Clear the rate to remove</span></form></td></tr>
            ) : (
              <tr key={r.id}><td data-l="Position">{r.position}</td><td data-l="Rate / hour">{money(r.rate)}</td><td data-l="Minimum hours">{r.min_hours ?? "—"}</td></tr>))}
          </tbody></table>}
          {laborAdmin && <form action={saveBillRate} className="inl" style={{ marginTop: 10 }} data-testid="add-bill-rate">
            <input type="hidden" name="org" value={outside.org_id} />
            <label className="f">Position<input name="position" maxLength={120} required placeholder="e.g. A1 Audio Engineer" data-testid="rate-position" /></label>
            <label className="f short">Rate / hour<input name="rate" type="number" min="1" step="0.01" required data-testid="rate-amount" /></label>
            <label className="f short">Min. hours<input name="min" type="number" min="0" max="24" step="0.5" placeholder="none" /></label>
            <button className="btn sm pri" data-testid="rate-add">Add rate</button></form>}
          <p className="small mut" style={{ margin: "8px 0 0" }}>Rates match a show&apos;s position names (capitals don&apos;t matter). A shift shorter than the minimum is billed at the minimum.</p>
        </section>
      )}
      {outside && (
        <section className="box sec" data-testid="labor-sent" id="labor-sent">
          <div className="bh"><h2>Invoices to production companies</h2></div>
          {laborSent.length === 0 ? <div className="empty">None yet. After a show, open it and choose Bill for hours.</div> : laborSent.map((c) => (
            <LaborInvoice key={c.id} inv={c} who="to the production company">
              {c.status === "sent" && laborAdmin && (
                <form action={voidLaborInvoice} style={{ marginTop: 6 }}><input type="hidden" name="invoice" value={c.id} />
                  <button className="btn sm ghost" data-testid="void-labor-invoice">Void</button></form>)}
            </LaborInvoice>))}
        </section>
      )}
    </Shell>
  );
}
