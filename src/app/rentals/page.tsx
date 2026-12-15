import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { accept, cancelRequest, createRequest, delivered, respond, returned, saveRentals, withdraw } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type Line = { label: string; qty: number; position: number; item_id?: string | null };
type Offer = { id: string; vendor_org: string; status: string; quote_total: number | null; quote_note: string | null; decline_reason: string | null; orgs?: { name: string } | null };
type Req = { id: string; event_id: string; title: string; venue: string | null; city: string | null; start_date: string; end_date: string; note: string | null; status: string;
  renter_org: string; orgs?: { name: string } | null; rental_request_lines: Line[]; rental_offers?: Offer[] };
type Avail = { item_id: string; item_name: string; needed: number; available: number; short: number };
type Vendor = { org_id: string; name: string; rental_note: string | null; coverage: string | null };

// Labels as the renter sees each company's answer, and as the rental company sees its own.
const RENTER: Record<string, [string, string]> = {
  requested: ["Waiting for a quote", "sent"], quoted: ["Quote received", "quoted"], declined: ["Declined", "declined"], accepted: ["Booked", "approved"],
  not_selected: ["Not selected", "draft"], withdrawn: ["Withdrawn", "draft"], cancelled: ["Cancelled", "draft"], delivered: ["Delivered", "routed"], returned: ["Returned", "approved"] };
const VENDOR: Record<string, [string, string]> = { ...RENTER, requested: ["Needs your quote", "sent"], quoted: ["Quote sent", "quoted"], accepted: ["Booked: deliver it", "approved"],
  not_selected: ["They went another way", "draft"], withdrawn: ["Withdrawn by the renter", "draft"] };
const REQ: Record<string, [string, string]> = { open: ["Open", "sent"], booked: ["Booked", "approved"], done: ["Returned", "approved"], closed: ["Closed", "draft"] };
const dates = (a: string, b: string) => fmtDate(a) + (b !== a ? ` – ${fmtDate(b)}` : "");
const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const Lines = ({ ls }: { ls: Line[] }) => (
  <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }} data-testid="rental-lines">
    {[...ls].sort((a, b) => a.position - b.position).map((l, i) => <li key={i}>{l.qty} × {l.label}</li>)}
  </ul>);

export default async function Rentals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const prod = s.memberships.filter((m) => m.orgs.kind === "production");
  let org: (typeof prod)[number] | undefined;
  for (const m of prod) { const { data } = await s.supabase.rpc("sees_gear", { p_org: m.org_id }); if (data) { org = m; break; } }
  if (!org) redirect("/");
  const P = org.org_id;
  const isAdmin = org.role === "admin";
  const tab = sp.tab === "received" ? "received" : "sent";
  const [{ data: manage }, { data: me }, { data: vendorsRaw, error: vendorsErr }, { data: sentRaw, error: sentErr }, { data: recvRaw, error: recvErr }] = await Promise.all([
    s.supabase.rpc("is_warehouse", { p_org: P }),
    s.supabase.from("orgs").select("rents_gear, rental_note").eq("id", P).maybeSingle(),
    s.supabase.rpc("rental_vendors", { p_org: P }),
    s.supabase.from("rental_requests").select("id, event_id, title, venue, city, start_date, end_date, note, status, renter_org, rental_request_lines(label, qty, position), rental_offers(id, vendor_org, status, quote_total, quote_note, decline_reason, orgs(name))")
      .eq("renter_org", P).order("created_at", { ascending: false }),
    s.supabase.from("rental_offers").select("id, vendor_org, status, quote_total, quote_note, decline_reason, rental_requests(id, event_id, title, venue, city, start_date, end_date, note, status, renter_org, orgs(name), rental_request_lines(label, qty, position))")
      .eq("vendor_org", P).order("created_at", { ascending: false }),
  ]);
  const can = !!manage;
  const vendors = (vendorsRaw ?? []) as Vendor[];
  const sent = (sentRaw ?? []) as unknown as Req[];
  const recv = ((recvRaw ?? []) as unknown as (Offer & { rental_requests: Req })[]).filter((o) => o.rental_requests);
  const waitingOnMe = recv.filter((o) => o.status === "requested" && o.rental_requests.status === "open").length;

  // New request form (from a show's shortages)
  let form: React.ReactNode = null;
  if (sp.event && can && /^[0-9a-f-]{36}$/i.test(sp.event)) {
    const evId = sp.event;
    const [{ data: ev }, { data: win }, { data: avail }] = await Promise.all([
      s.supabase.from("events").select("id, name, start_date, end_date, production_org").eq("id", evId).eq("production_org", P).maybeSingle(),
      s.supabase.from("event_gear").select("prep_days, return_days").eq("event_id", evId).maybeSingle(),
      s.supabase.rpc("gear_availability", { p_event: evId }),
    ]);
    if (ev) {
      const shorts = ((avail ?? []) as Avail[]).filter((a) => a.short > 0);
      const from = addDays(ev.start_date, -(win?.prep_days ?? 1)), to = addDays(ev.end_date ?? ev.start_date, win?.return_days ?? 1);
      const extra = 3;
      const rows = shorts.length + extra;
      form = (
        <section className="box sec" data-testid="rental-new">
          <div className="bh"><h2>Request a rental: {ev.name}</h2><Link href={`/events/${ev.id}/gear`} className="r small">Back to gear list</Link></div>
          <p className="small mut" style={{ marginTop: 0 }}>For {dates(from, to)}, the show&apos;s gear hold including prep and return days. Each company you pick quotes one total; you book one.</p>
          {vendorsErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load rental companies. Refresh the page to try again.</div> : vendors.length === 0 ? <div className="empty" data-testid="no-vendors">No other company on MyAVSpace takes rental requests yet. A company admin turns this on under Rentals → Received.</div> : (
            <form action={createRequest} className="roster-filters">
              <input type="hidden" name="event" value={ev.id} /><input type="hidden" name="back" value="new" /><input type="hidden" name="rows" value={rows} />
              <div className="full">
                <b className="small">What you need</b>
                {shorts.length === 0 && <p className="small mut" style={{ margin: "4px 0 0" }}>Nothing on this show is short right now. Add items below if you still want to rent.</p>}
                <table className="stack" style={{ marginTop: 6 }}><thead><tr><th></th><th>Item</th><th>Qty</th></tr></thead>
                  <tbody>
                    {shorts.map((a, i) => (
                      <tr key={a.item_id} data-testid="rental-short-row">
                        <td data-l=""><input type="checkbox" name={`inc_${i}`} defaultChecked aria-label={`Rent ${a.item_name}`} style={{ width: "auto" }} /></td>
                        <td data-l="Item"><input type="hidden" name={`item_${i}`} value={a.item_id} /><input type="hidden" name={`label_${i}`} value={a.item_name} /><b>{a.item_name}</b>
                          <div className="small mut">{a.short} short ({a.needed} needed, {a.available} free)</div></td>
                        <td data-l="Qty"><input name={`qty_${i}`} type="number" min={1} max={10000} defaultValue={a.short} aria-label={`Quantity of ${a.item_name}`} style={{ width: 90 }} data-testid="rental-qty" /></td>
                      </tr>))}
                    {Array.from({ length: extra }, (_, k) => { const i = shorts.length + k; return (
                      <tr key={i} data-testid="rental-extra-row">
                        <td data-l=""></td>
                        <td data-l="Item"><input name={`label_${i}`} maxLength={200} placeholder={k === 0 ? "Anything else, e.g. 2 x 75\" monitor on stand" : "Another item (optional)"} aria-label={`Other item ${k + 1}`} data-testid="rental-extra-label" /></td>
                        <td data-l="Qty"><input name={`qty_${i}`} type="number" min={1} max={10000} aria-label={`Quantity of other item ${k + 1}`} style={{ width: 90 }} data-testid="rental-extra-qty" /></td>
                      </tr>); })}
                  </tbody></table>
              </div>
              <div className="full">
                <b className="small">Ask these companies</b>
                <div className="list" style={{ marginTop: 4 }}>{vendors.map((x) => (
                  <label key={x.org_id} className="hrow small" style={{ cursor: "pointer" }} data-testid="vendor-option" data-name={x.name}>
                    <span className="row" style={{ gap: 8 }}><input type="checkbox" name="vendor" value={x.org_id} aria-label={`Ask ${x.name}`} style={{ width: "auto" }} />
                      <span><b>{x.name}</b>{(x.rental_note || x.coverage) && <div className="mut">{[x.rental_note, x.coverage].filter(Boolean).join(" · ")}</div>}</span></span>
                  </label>))}</div>
              </div>
              <label className="f full">Note for the rental companies<textarea name="note" rows={2} maxLength={1000} placeholder="e.g. Delivery to the venue dock, or we pick up" data-testid="rental-note" /></label>
              <div className="full"><button className="btn pri" data-testid="rental-send">Send rental request</button></div>
            </form>
          )}
        </section>);
    }
  }

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/rentals" title="Rentals">
      <div className="head"><div><h1>Rentals</h1>
        <p className="sub">{org.orgs.name} · gear you rent from other AV companies, and rental requests sent to you.{can ? "" : " View only: the warehouse manager or a company admin makes changes."}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {form}
      <div className="tabs">
        <Link href="/rentals" className={tab === "sent" ? "on" : ""} data-testid="rtab-sent">Renting ({sent.filter((r) => r.status === "open" || r.status === "booked").length})</Link>
        <Link href="/rentals?tab=received" className={tab === "received" ? "on" : ""} data-testid="rtab-received">Requests to you{waitingOnMe ? ` (${waitingOnMe} new)` : ""}</Link>
      </div>

      {tab === "sent" && <>
        {sentErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your rental requests. Refresh the page to try again.</div>}
        {!sentErr && sent.length === 0 && <div className="empty" data-testid="sent-empty">No rental requests yet. When a show is short on gear, open its gear list and choose Request a rental.</div>}
        {sent.map((r) => {
          const offers = [...(r.rental_offers ?? [])].sort((a, b) => (b.quote_total ? 1 : 0) - (a.quote_total ? 1 : 0));
          const open = r.status === "open";
          const booked = offers.find((o) => ["accepted", "delivered", "returned"].includes(o.status));
          return (
            <section key={r.id} className="box sec" data-testid="sent-request" data-title={r.title}>
              <div className="bh" style={{ flexWrap: "wrap" }}><h2>{r.title}</h2><span className="small mut">{dates(r.start_date, r.end_date)}{r.city ? ` · ${r.city}` : ""}</span>
                <span style={{ marginLeft: "auto" }} data-testid="sent-status"><Chip s={REQ[r.status][1]} label={REQ[r.status][0]} /></span></div>
              <Lines ls={r.rental_request_lines} />
              {r.note && <p className="small mut" style={{ margin: "6px 0 0" }}>Your note: {r.note}</p>}
              <div className="list" style={{ marginTop: 10 }}>{offers.map((o) => (
                <div key={o.id} className="hrow" data-testid="sent-offer" data-co={o.orgs?.name}>
                  <span><b>{o.orgs?.name ?? "Company"}</b>
                    {o.quote_total != null && o.status !== "declined" && <span className="small"> · <b data-testid="offer-total">{money(o.quote_total)}</b></span>}
                    {o.quote_note && o.status !== "declined" && <div className="small mut">{o.quote_note}</div>}
                    {o.status === "declined" && o.decline_reason && <div className="small mut">{o.decline_reason}</div>}</span>
                  <span className="row">
                    <span data-testid="offer-status"><Chip s={RENTER[o.status][1]} label={RENTER[o.status][0]} /></span>
                    {can && open && o.status === "quoted" && <form action={accept}><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="event" value={r.event_id} />
                      <button className="btn sm pri" data-testid="accept-offer">Book this rental</button></form>}
                    {can && open && (o.status === "requested" || o.status === "quoted") && <form action={withdraw}><input type="hidden" name="offer" value={o.id} />
                      <button className="btn sm" data-testid="withdraw-offer">Withdraw</button></form>}
                  </span>
                </div>))}</div>
              <div className="row small" style={{ gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                <Link href={`/events/${r.event_id}/gear`} data-testid="open-gear">Open gear list</Link>
                {can && (open || (r.status === "booked" && booked?.status === "accepted")) && (
                  <details><summary data-testid="cancel-open">{open ? "Close without booking" : "Cancel this booking"}</summary>
                    <form action={cancelRequest} className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                      <input type="hidden" name="req" value={r.id} /><input type="hidden" name="event" value={r.event_id} />
                      <label className="small chk"><input type="checkbox" name="confirm" data-testid="cancel-confirm" /> Yes, {open ? "close this request. Every company asked is told." : `cancel the booking with ${booked?.orgs?.name ?? "the rental company"}. They're told.`}</label>
                      <button className="btn sm" data-testid="cancel-btn">{open ? "Close request" : "Cancel booking"}</button></form></details>)}
              </div>
            </section>);
        })}
      </>}

      {tab === "received" && <>
        {isAdmin && (
          <form action={saveRentals} className="box form sec" data-testid="rent-settings">
            <input type="hidden" name="org" value={P} /><input type="hidden" name="tab" value="received" />
            <h2 className="full" style={{ margin: 0 }}>We rent gear</h2>
            <label className="full chk small"><input type="checkbox" name="on" defaultChecked={!!me?.rents_gear} data-testid="rents-gear" />
              <span>Let other AV companies on MyAVSpace send {org.orgs.name} rental requests</span></label>
            <label className="f full">What you rent (shown to companies asking)<input name="note" maxLength={400} defaultValue={me?.rental_note ?? ""} placeholder="e.g. Audio, LED walls and staging. Delivery in Chicago." data-testid="rental-blurb" /></label>
            <div className="full"><button className="btn" data-testid="save-rent-settings">Save</button></div>
          </form>
        )}
        {!isAdmin && !me?.rents_gear && <p className="small mut">Your company doesn&apos;t take rental requests. A company admin can turn this on here.</p>}
        {recvErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load rental requests you received. Refresh the page to try again.</div>}
        {!recvErr && recv.length === 0 && <div className="empty" data-testid="received-empty">{me?.rents_gear ? "No rental requests yet." : "No rental requests. Turn on We rent gear so other companies can ask you."}</div>}
        {recv.map((o) => {
          const r = o.rental_requests;
          const open = r.status === "open" && (o.status === "requested" || o.status === "quoted");
          return (
            <section key={o.id} className="box sec" data-testid="received-request" data-title={r.title}>
              <div className="bh" style={{ flexWrap: "wrap" }}><h2>{r.title}</h2><span className="small mut">{r.orgs?.name ?? "AV company"} · {dates(r.start_date, r.end_date)}{[r.venue, r.city].filter(Boolean).length ? ` · ${[r.venue, r.city].filter(Boolean).join(", ")}` : ""}</span>
                <span style={{ marginLeft: "auto" }} data-testid="received-status"><Chip s={VENDOR[o.status][1]} label={VENDOR[o.status][0]} /></span></div>
              <Lines ls={r.rental_request_lines} />
              {r.note && <p className="flash small" style={{ margin: "8px 0 0" }} data-testid="renter-note"><b>Note from {r.orgs?.name ?? "the renter"}:</b> {r.note}</p>}
              {o.quote_total != null && !open && o.status !== "declined" && <p className="small" style={{ margin: "8px 0 0" }}>Your quote: <b>{money(o.quote_total)}</b>{o.quote_note ? ` · ${o.quote_note}` : ""}</p>}
              {can && open && (
                <form action={respond} className="inl">
                  <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="tab" value="received" />
                  <label className="f short">Total $<input name="total" type="number" min="1" step="0.01" defaultValue={o.quote_total ?? undefined} data-testid="rq-total" /></label>
                  <label className="f" style={{ flex: 2 }}>Note<input name="note" maxLength={1000} defaultValue={o.quote_note ?? ""} placeholder="e.g. Includes delivery and pickup" data-testid="rq-note" /></label>
                  <button className="btn sm pri" data-testid="rq-send">{o.status === "quoted" ? "Update quote" : "Send quote"}</button>
                </form>)}
              {can && open && o.status === "requested" && (
                <details className="small" style={{ marginTop: 6 }}><summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="rq-decline-toggle">Can&apos;t do it?</summary>
                  <form action={respond} className="inl"><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="decline" value="1" /><input type="hidden" name="tab" value="received" />
                    <label className="f">Reason (optional)<input name="reason" maxLength={400} /></label><button className="btn sm" data-testid="rq-decline">Decline request</button></form></details>)}
              {can && o.status === "accepted" && <form action={delivered} style={{ marginTop: 10 }}><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="tab" value="received" />
                <button className="btn sm pri" data-testid="mark-delivered">Mark delivered</button></form>}
              {can && o.status === "delivered" && <form action={returned} style={{ marginTop: 10 }}><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="tab" value="received" />
                <button className="btn sm" data-testid="mark-returned">Mark returned</button></form>}
            </section>);
        })}
      </>}
    </Shell>
  );
}
