import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LaborInvoice, { type LaborInv } from "@/app/billing/LaborInvoice";
import { sendLaborInvoice, voidLaborInvoice } from "@/app/billing/labor-actions";
import { featureOn } from "@/lib/flags";
import { compensationLedger, type LaborInvIn } from "@/lib/change-reconcile";

// An outside labor company bills the production company for a show, from approved worked hours.
type B = { offer_id: string; labor_org: string; labor_name: string; work_date: string; job_position: string; crew_name: string | null; hours: number; bill_hours: number; rate: number | null; amount: number | null };

export default async function Bill({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const { data: ev } = await sb.from("events").select("id, name, start_date, end_date").eq("id", id).maybeSingle();
  if (!ev) notFound();
  const labs = s.memberships.filter((m) => m.orgs.kind === "labor");
  const [{ data: bill, error }, { data: invs }] = await Promise.all([
    sb.rpc("labor_billable", { p_event: id }),
    labs.length ? sb.from("labor_invoices").select("id, number, event_id, labor_org, total, status, notes, due_date, created_at, paid_note, lines, events(name)").eq("event_id", id).in("labor_org", labs.map((l) => l.org_id)).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);
  const rows = (error ? [] : bill ?? []) as B[];
  const byOrg = [...new Set(rows.map((r) => r.labor_org))];
  const sent = (invs ?? []) as unknown as LaborInv[];
  const isAdmin = (org: string) => labs.some((l) => l.org_id === org && l.role === "admin");
  // Ledger 4: crew compensation vs what was billed (ships disabled: change_reconciliation). The labor company's admins only;
  // production and planners never see technician pay. A failed read shows an error, never zeros.
  const adminOrgs = featureOn("change_reconciliation") ? labs.filter((l) => l.role === "admin").map((l) => l.org_id) : [];
  const invAll = (invs ?? []) as unknown as (LaborInvIn & { labor_org: string })[];
  const billedOffers = [...new Set(invAll.filter((v) => adminOrgs.includes(v.labor_org)).flatMap((v) => (v.lines ?? []).map((l) => l.offer_id).filter((x): x is string => !!x)))];
  const [pr, wr] = billedOffers.length ? await Promise.all([
    sb.from("offer_pay").select("offer_id, pay_rate, pay_unit").in("offer_id", billedOffers),
    sb.from("worked_hours").select("offer_id, hours, status").in("offer_id", billedOffers),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const ledErr = adminOrgs.length > 0 && !!(pr.error || wr.error);
  const ledgers = adminOrgs.length && !ledErr ? adminOrgs.map((org) => ({ org, name: labs.find((l) => l.org_id === org)?.orgs.name ?? "Your company",
    l: compensationLedger({ invoices: invAll.filter((v) => v.labor_org === org), pay: (pr.data ?? []) as { offer_id: string; pay_rate: number; pay_unit: string }[],
      worked: (wr.data ?? []) as { offer_id: string; hours: number | null; status: string }[], unbilled: rows.filter((r) => r.labor_org === org) }) }))
    .filter((x) => x.l.shifts > 0 || x.l.unbilledShifts > 0) : [];

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/billing" title={`${ev.name}: bill`}>
      <div className="head"><div>
        <Link href={`/events/${id}`} className="small mut">← {ev.name}</Link>
        <h1 style={{ marginTop: 6 }}>Bill for hours</h1>
        <p className="sub">{ev.name} · {fmtDate(ev.start_date)}{ev.end_date && ev.end_date !== ev.start_date ? ` – ${fmtDate(ev.end_date)}` : ""} · approved hours your crew worked, ready to invoice the production company</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {labs.length === 0 ? <div className="empty">Only outside labor companies bill from this page. In-house crew send crew invoices from Invoices.</div> : <>
        {rows.length === 0 && <section className="box sec"><div className="empty" data-testid="bill-empty">Nothing to bill: no approved hours that aren&apos;t on an invoice already. Approve worked hours on the show page first.</div></section>}
        {byOrg.map((org) => {
          const rs = rows.filter((r) => r.labor_org === org);
          const can = isAdmin(org);
          const missing = rs.filter((r) => r.rate == null).length;
          return (
            <form key={org} action={sendLaborInvoice} className="box sec" data-testid="bill-form">
              <input type="hidden" name="event" value={id} /><input type="hidden" name="labor" value={org} />
              <div className="bh"><h2>{rs[0].labor_name}</h2><span className="small mut">{rs.length} shift{rs.length === 1 ? "" : "s"} ready</span></div>
              {missing > 0 && <p className="small" style={{ margin: "0 0 8px" }}>{missing} shift{missing === 1 ? " has" : "s have"} no bill rate for {missing === 1 ? "its" : "their"} position. Type a rate below, or add it to your <Link href="/billing">rate card</Link>.</p>}
              <table className="stack"><thead><tr><th></th><th>Shift</th><th className="num">Worked</th><th className="num">Billed</th><th>Rate / hour</th><th className="num">Amount at card rate</th></tr></thead><tbody>
                {rs.map((r) => (
                  <tr key={r.offer_id} data-testid="bill-row">
                    <td data-l=""><input type="checkbox" name="offer" value={r.offer_id} defaultChecked disabled={!can} aria-label={`Bill ${r.job_position}, ${r.crew_name ?? "crew"}`} style={{ width: "auto" }} /></td>
                    <td data-l="Shift"><b>{r.job_position}</b><div className="small mut">{r.crew_name ?? "Crew"} · {fmtDate(r.work_date)}</div></td>
                    <td data-l="Worked" className="num">{r.hours} h</td>
                    <td data-l="Billed" className="num">{r.bill_hours} h{Number(r.bill_hours) > Number(r.hours) && <div className="small mut">minimum</div>}</td>
                    <td data-l="Rate / hour"><input name={`rate_${r.offer_id}`} type="number" min="0.01" step="0.01" defaultValue={r.rate ?? ""} disabled={!can} aria-label={`Rate for ${r.job_position}`} style={{ width: 100 }} data-testid="bill-rate" /></td>
                    <td data-l="Amount" className="num">{r.amount != null ? money(r.amount) : "—"}</td>
                  </tr>))}
              </tbody></table>
              {can ? <>
                <div style={{ marginTop: 10 }}><b className="small">Other charges (optional)</b>
                  {[0, 1, 2].map((i) => <div key={i} className="row" style={{ gap: 6, marginTop: 4 }}>
                    <input name={`xl_${i}`} maxLength={200} placeholder={i === 0 ? "e.g. Parking, per diem, travel" : "Another charge"} aria-label={`Other charge ${i + 1}`} style={{ flex: 2 }} />
                    <input name={`xa_${i}`} type="number" step="0.01" placeholder="$" aria-label={`Amount of other charge ${i + 1}`} style={{ width: 110 }} /></div>)}</div>
                <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <label className="f" style={{ flex: 2 }}>Note to the production company<input name="notes" maxLength={1000} placeholder="e.g. Net 30. Thanks for the work!" /></label>
                  <label className="f short">Due<input name="due" type="date" /></label></div>
                <div className="row" style={{ gap: 10, marginTop: 10 }}><button className="btn pri" data-testid="bill-send">Send invoice</button>
                  <span className="small mut">Totals are worked out from billed hours × rate when you send. Billing is off in the pilot: nothing is charged.</span></div>
              </> : <p className="small mut" style={{ margin: "8px 0 0" }}>Only a company admin sends invoices.</p>}
            </form>);
        })}
        {ledErr && <div className="flash err small" role="alert" data-testid="comp-error">Crew pay comparison couldn&apos;t load. Refresh the page to try again.</div>}
        {ledgers.map(({ org, name, l }) => (
          <section key={org} className="box sec" data-testid="comp-ledger" aria-label={`Crew pay vs billed, ${name}`}>
            <div className="bh"><h2>Crew pay vs billed</h2><span className="small mut">{name} admins only · never shown to the production company or client</span></div>
            <div className="kv small">
              <span className="mut">Billed for crew</span><span data-testid="comp-billed">{money(l.billedCrew)} · {l.shifts - l.noPay} shift{l.shifts - l.noPay === 1 ? "" : "s"}</span>
              <span className="mut">Crew pay at offer rates</span><span data-testid="comp-pay">{money(l.crewPay)}</span>
              <span className="mut">Difference</span><b data-testid="comp-diff">{money(l.difference)}</b>
              {l.otherCharges > 0 && <><span className="mut">Other charges billed</span><span>{money(l.otherCharges)}</span></>}
            </div>
            {(l.noPay > 0 || l.unbilledShifts > 0) && <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }} data-testid="comp-flags">
              {l.noPay > 0 && <li data-testid="comp-nopay">{l.noPay} billed shift{l.noPay === 1 ? " has" : "s have"} no readable pay rate and {l.noPay === 1 ? "is" : "are"} left out of the difference.</li>}
              {l.unbilledShifts > 0 && <li data-testid="comp-unbilled">{l.unbilledShifts} approved shift{l.unbilledShifts === 1 ? "" : "s"} ({l.unbilledHours} h) not billed yet.</li>}
            </ul>}
            <p className="small mut" style={{ margin: "6px 0 0" }}>Day rates count once per shift. Estimate only: nothing is paid or charged from here.</p>
          </section>))}
        {sent.length > 0 && (
          <section className="box sec" data-testid="bill-sent">
            <div className="bh"><h2>Sent for this show</h2></div>
            {sent.map((c) => (
              <LaborInvoice key={c.id} inv={c} who="to the production company">
                {c.status === "sent" && labs.some((l) => l.role === "admin") && (
                  <form action={voidLaborInvoice} style={{ marginTop: 6 }}><input type="hidden" name="invoice" value={c.id} /><input type="hidden" name="back" value={`/events/${id}/bill`} />
                    <button className="btn sm ghost">Void</button></form>)}
              </LaborInvoice>))}
            <p className="small mut" style={{ margin: "6px 0 0" }}>Open total: {money(sent.filter((c) => c.status === "sent").reduce((a, c) => a + Number(c.total), 0))}</p>
          </section>)}
      </>}
    </Shell>
  );
}
