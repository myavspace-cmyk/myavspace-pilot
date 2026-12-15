import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { wrapVerification } from "@/lib/wrap-check";
import { wrapGear } from "./actions";

// Wrap check-in: bring a show's gear back into the warehouse in one pass, note damage, and see rentals due back.
type Sec = { id: string; label: string; position: number };
type Line = { id: string; section_id: string; item_id: string; qty: number; status: string; note: string | null };
type Rental = { id: string; end_date: string; rental_request_lines: { label: string; qty: number }[]; rental_offers: { status: string; orgs: { name: string } | null }[] };
const OUT = ["planned", "pulled", "packed", "loaded"];

export default async function Wrap({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const { data: ev } = await sb.from("events").select("id, name, start_date, end_date, production_org").eq("id", id).maybeSingle();
  if (!ev) notFound();
  const { data: sees } = await sb.rpc("sees_gear", { p_org: ev.production_org });
  if (!sees) redirect(`/events/${id}`);
  const [{ data: can }, { data: secs, error: secErr }, { data: lines, error: lineErr }, { data: items }, { data: rents }, { data: today }] = await Promise.all([
    sb.rpc("is_warehouse", { p_org: ev.production_org }),
    sb.from("gear_sections").select("id, label, position").eq("event_id", id).order("position"),
    sb.from("gear_lines").select("id, section_id, item_id, qty, status, note").eq("event_id", id),
    sb.from("inventory_items").select("id, name").eq("org_id", ev.production_org),
    sb.from("rental_requests").select("id, end_date, rental_request_lines(label, qty), rental_offers(status, orgs(name))").eq("event_id", id).in("status", ["booked", "done"]),
    sb.rpc("pilot_today"),
  ]);
  const itemName = new Map(((items ?? []) as { id: string; name: string }[]).map((i) => [i.id, i.name]));
  const ls = (lines ?? []) as Line[];
  const out = ls.filter((l) => OUT.includes(l.status));
  const back = ls.filter((l) => l.status === "returned").reduce((a, l) => a + l.qty, 0);
  const damaged = ls.filter((l) => l.status === "damaged");
  const t = String(today ?? "");
  const ended = (ev.end_date ?? ev.start_date) <= t;
  const rentals = ((rents ?? []) as unknown as Rental[]).map((r) => ({ ...r, b: r.rental_offers.find((o) => ["accepted", "delivered", "returned"].includes(o.status)) })).filter((r) => r.b);
  // Wrap verification (ships with consistency_checks): one answer to "is this show wrapped?". Read-only.
  const verify = featureOn("consistency_checks") && t ? wrapVerification({ today: t, end: ev.end_date ?? ev.start_date, gear: ls,
    rentals: rentals.map((r) => ({ id: r.id, vendor: r.b!.orgs?.name ?? "a rental company", end_date: r.end_date, status: r.b!.status,
      summary: r.rental_request_lines.slice(0, 3).map((l) => `${l.qty} × ${l.label}`).join(", ") || "rental" })) }) : null;

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/warehouse" title={`${ev.name}: wrap`}>
      <div className="head"><div>
        <Link href={`/events/${id}/day`} className="small mut">← Show day</Link>
        <h1 style={{ marginTop: 6 }}>Wrap check-in</h1>
        <p className="sub">{ev.name} · {fmtDate(ev.start_date)}{ev.end_date && ev.end_date !== ev.start_date ? ` – ${fmtDate(ev.end_date)}` : ""}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec" data-testid="wrap-summary">
        <p style={{ margin: 0 }}><b data-testid="wrap-out">{secErr || lineErr ? "—" : out.reduce((a, l) => a + l.qty, 0)}</b> units still out · <b>{secErr || lineErr ? "—" : back}</b> returned · <b data-testid="wrap-damaged">{secErr || lineErr ? "—" : damaged.reduce((a, l) => a + l.qty, 0)}</b> damaged</p>
        {!ended && <p className="small mut" style={{ margin: "6px 0 0" }}>The show hasn&apos;t ended yet. You can still check gear in early.</p>}
        {!can && <p className="small mut" style={{ margin: "6px 0 0" }}>View only: the warehouse manager or a company admin checks gear in.</p>}
      </section>
      {verify?.ended && (
        <section className="box sec" data-testid="wrap-verify" aria-labelledby="wv-h">
          <div className="bh"><h2 id="wv-h">Wrap verification</h2>{verify.complete ? <span className="chip green" data-testid="wrap-complete">Wrapped</span> : <span className="chip amber" data-testid="wrap-incomplete">Not wrapped yet</span>}</div>
          {verify.items.length === 0 ? <p className="small mut" style={{ margin: 0 }}>All gear is back and every rental is marked returned.</p>
            : <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{verify.items.map((x) => <li key={x.id} data-testid={`wrap-item`} data-level={x.level}>{x.text}.</li>)}</ul>}
        </section>)}

      {rentals.length > 0 && (
        <section className="box sec" data-testid="wrap-rentals">
          <div className="bh"><h2>Rentals</h2><Link href="/rentals" className="r small">Open Rentals</Link></div>
          <div className="list">{rentals.map((r) => {
            const st = r.b!.status; const due = st === "delivered" && r.end_date <= t;
            return (
              <div key={r.id} className="hrow small" data-testid="wrap-rental">
                <span><b>{r.b!.orgs?.name ?? "Rental company"}</b> · {r.rental_request_lines.map((l) => `${l.qty} × ${l.label}`).join(", ")}</span>
                <span>{st === "returned" ? <span className="chip green">Returned</span> : st === "delivered"
                  ? <span className={`chip ${due ? (r.end_date < t ? "red" : "amber") : "blue"}`} data-testid="wrap-rental-status">{due ? `Due back ${fmtDate(r.end_date)}` : `Back by ${fmtDate(r.end_date)}`}</span>
                  : <span className="chip" data-testid="wrap-rental-undelivered">{verify?.ended ? "Never marked delivered" : "Not delivered yet"}</span>}</span>
              </div>); })}</div>
          <p className="small mut" style={{ margin: "6px 0 0" }}>Send rented gear back to the rental company. They mark it returned on their side, and it shows here.</p>
        </section>)}

      {secErr || lineErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the gear to check in. Refresh the page to try again.</div> : out.length === 0 ? (
        <section className="box sec"><div className="empty" data-testid="wrap-done">{ls.length === 0 ? "This show has no gear list." : "All gear is checked in."}</div></section>
      ) : can ? (
        <form action={wrapGear} data-testid="wrap-form">
          <input type="hidden" name="event" value={id} />
          {((secs ?? []) as Sec[]).map((x) => {
            const sl = out.filter((l) => l.section_id === x.id);
            if (sl.length === 0) return null;
            return (
              <section key={x.id} className="box sec" data-testid="wrap-section">
                <div className="bh"><h2>{x.label}</h2><span className="small mut">{sl.reduce((a, l) => a + l.qty, 0)} units out</span></div>
                <table className="stack"><thead><tr><th>Item</th><th>Qty</th><th>Coming back</th><th>Damage note</th></tr></thead><tbody>
                  {sl.map((l) => (
                    <tr key={l.id} data-testid="wrap-line">
                      <td data-l="Item"><b>{itemName.get(l.item_id) ?? "Item"}</b><div className="small mut">{l.status}</div></td>
                      <td data-l="Qty">{l.qty}</td>
                      <td data-l="Coming back"><select name={`s_${l.id}`} defaultValue={ended ? "returned" : "out"} aria-label={`${itemName.get(l.item_id) ?? "Item"} comes back`} data-testid="wrap-status">
                        <option value="returned">Returned OK</option><option value="damaged">Damaged</option><option value="out">Still out</option></select></td>
                      <td data-l="Damage note"><input name={`n_${l.id}`} maxLength={500} placeholder="Required if damaged" aria-label={`Damage note for ${itemName.get(l.item_id) ?? "item"}`} data-testid="wrap-note" /></td>
                    </tr>))}
                </tbody></table>
              </section>);
          })}
          <div className="row" style={{ gap: 10, marginTop: 4 }}>
            <button className="btn pri" data-testid="wrap-submit">Check in gear</button>
            <span className="small mut">Everything set to Returned OK or Damaged is checked in. Still out stays as it is.{ended ? "" : " Before the show ends, every line starts as Still out."}</span>
          </div>
        </form>
      ) : null}

      {damaged.length > 0 && (
        <section className="box sec" data-testid="wrap-damage-list" style={{ marginTop: 14 }}>
          <div className="bh"><h2>Damaged on this show</h2></div>
          <div className="list">{damaged.map((l) => <div key={l.id} className="hrow small"><span><b>{l.qty} × {itemName.get(l.item_id) ?? "Item"}</b></span><span className="mut">{l.note}</span></div>)}</div>
        </section>)}
    </Shell>
  );
}
