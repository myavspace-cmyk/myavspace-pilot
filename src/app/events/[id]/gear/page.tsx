import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { gearScopeCheck, type ScopeIssue } from "@/lib/gear-scope";
import { addLine, addSection, applyKit, clearFlag, deleteSection, saveAsKit, setQty, setSectionStatus, setStatus, setWindow } from "./actions";

type Section = { id: string; source: "quote" | "change" | "manual"; quote_id: string | null; change_id: string | null; line_no: number | null; label: string; quote_qty: number | null; position: number;
  kit_id: string | null; suggested_kit: string | null; flag: "change" | "kit_filled" | null };
type Line = { id: string; section_id: string; item_id: string; qty: number; status: string; note: string | null };
type Avail = { item_id: string; item_name: string; needed: number; owned: number; elsewhere: number; available: number; short: number };
const STATUS: Record<string, [string, string]> = { planned: ["Planned", ""], pulled: ["Pulled", "blue"], packed: ["Packed", "blue"], loaded: ["Loaded", "green"], returned: ["Returned", "green"], damaged: ["Damaged", "red"] };
const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export default async function GearPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser(); const sb = s.supabase;
  const { data: ev } = await sb.from("events").select("id, name, start_date, end_date, production_org").eq("id", id).maybeSingle();
  if (!ev) notFound();
  const { data: sees } = await sb.rpc("sees_gear", { p_org: ev.production_org });
  if (!sees) notFound();
  const [{ data: manage }, { data: win }, { data: secRaw }, { data: lineRaw }, { data: items }, { data: kits }, { data: avail }, { data: quotes }, { data: rentRaw }] = await Promise.all([
    sb.rpc("is_warehouse", { p_org: ev.production_org }),
    sb.from("event_gear").select("prep_days, return_days").eq("event_id", id).maybeSingle(),
    sb.from("gear_sections").select("id, source, quote_id, change_id, line_no, label, quote_qty, position, kit_id, suggested_kit, flag").eq("event_id", id).order("position"),
    sb.from("gear_lines").select("id, section_id, item_id, qty, status, note").eq("event_id", id),
    sb.from("inventory_items").select("id, name, quantity, active").eq("org_id", ev.production_org).order("name"),
    sb.from("kits").select("id, name, kit_items(item_id, qty)").eq("org_id", ev.production_org).order("name"),
    sb.rpc("gear_availability", { p_event: id }),
    sb.from("quotes").select("status").eq("event_id", id),
    sb.from("rental_requests").select("id, status, rental_request_lines(item_id, qty), rental_offers(status, quote_total, orgs(name))").eq("event_id", id).order("created_at"),
  ]);
  const can = !!manage;
  type Rent = { id: string; status: string; rental_request_lines: { item_id: string | null; qty: number }[]; rental_offers: { status: string; quote_total: number | null; orgs: { name: string } | null }[] };
  const rentals = (rentRaw ?? []) as unknown as Rent[];
  const BOOKED = ["accepted", "delivered", "returned"];
  // units of each item covered by a booked rental (already counted in availability)
  const rentedQty = new Map<string, number>();
  for (const r of rentals) if (r.rental_offers.some((o) => BOOKED.includes(o.status))) for (const l of r.rental_request_lines) if (l.item_id) rentedQty.set(l.item_id, (rentedQty.get(l.item_id) ?? 0) + l.qty);
  const rentalLine = (r: Rent) => {
    const b = r.rental_offers.find((o) => BOOKED.includes(o.status));
    if (b) return `${b.status === "accepted" ? "Booked" : b.status === "delivered" ? "Delivered" : "Returned"} with ${b.orgs?.name ?? "a rental company"}${b.quote_total != null ? ` · ${money(b.quote_total)}` : ""}`;
    if (r.status === "open") { const q = r.rental_offers.filter((o) => o.status === "quoted").length; return q ? `${q} quote${q === 1 ? "" : "s"} to compare` : "Waiting for quotes"; }
    return "Closed";
  };
  const sections = (secRaw ?? []) as Section[];
  const lines = (lineRaw ?? []) as Line[];
  const itemName = new Map((items ?? []).map((i) => [i.id, i.name]));
  const activeItems = (items ?? []).filter((i) => i.active);
  const kitList = (kits ?? []) as unknown as { id: string; name: string; kit_items: { item_id: string; qty: number }[] }[];
  const kitName = new Map(kitList.map((k) => [k.id, k.name]));
  const av = new Map(((avail ?? []) as Avail[]).map((a) => [a.item_id, a]));
  const shorts = ((avail ?? []) as Avail[]).filter((a) => a.short > 0);
  const prep = win?.prep_days ?? 1, ret = win?.return_days ?? 1;
  const holdFrom = addDays(ev.start_date, -prep), holdTo = addDays(ev.end_date, ret);
  const flagged = sections.filter((x) => x.flag).length;
  const empty = sections.filter((x) => !lines.some((l) => l.section_id === x.id)).length;
  const approved = (quotes ?? []).some((q) => q.status === "approved");
  // Gear plan vs approved scope (ships disabled: gear_reconciliation). Read-only; any failed read shows an error, never "all clear".
  const scopeOn = featureOn("gear_reconciliation");
  const [sq, sc, sp2] = scopeOn ? await Promise.all([
    sb.from("quotes").select("id, lines").eq("event_id", id).eq("status", "approved"),
    sb.from("change_requests").select("id, title, change_revisions(rev_no, lines)").eq("event_id", id).eq("status", "approved"),
    sb.from("av_positions").select("acronym, title"),
  ]) : [null, null, null];
  const scopeErr = scopeOn && !!(sq?.error || sc?.error || sp2?.error);
  type Ln = { label: string; qty: number; rate: number };
  const scope: ScopeIssue[] = scopeOn && !scopeErr ? gearScopeCheck({
    sections: sections.map((x) => ({ ...x, hasGear: lines.some((l) => l.section_id === x.id) })),
    approvedQuote: ((sq?.data ?? []) as { id: string; lines: Ln[] }[])[0] ?? null,
    approvedChanges: ((sc?.data ?? []) as { id: string; title: string; change_revisions: { rev_no: number; lines: Ln[] }[] }[]).map((c) => ({ id: c.id, title: c.title,
      lines: [...(c.change_revisions ?? [])].sort((a, b) => b.rev_no - a.rev_no)[0]?.lines ?? [] })),
    positionNames: ((sp2?.data ?? []) as { acronym: string | null; title: string | null }[]).flatMap((p) => [p.acronym ?? "", p.title ?? ""]) }) : [];
  const scopeText = (x: ScopeIssue) =>
    x.kind === "qty_changed" ? `${x.label}: the approved quote now says ${x.now} (gear was drafted for ${x.was}).`
    : x.kind === "line_changed" ? `${x.label}: this quote line is now "${x.now}". Check the gear still fits.`
    : x.kind === "not_in_scope" ? `${x.label}: gear is planned but ${x.why === "quote_line_removed" ? "the line is no longer in the approved quote" : x.why === "quote_not_approved" ? "its quote is no longer the approved one" : "its change is no longer approved"}.`
    : x.kind === "credit_drafted" ? `${x.label}: this is a credit or removal in an approved change, so it needs no gear.${x.alsoPlanned.length ? ` Check whether gear under ${x.alsoPlanned.join(", ")} should come off.` : ""}`
    : x.kind === "crew_line" ? `${x.label}: looks like crew, not gear. Nothing to pull.`
    : `Approved change "${x.title}" has ${x.lines} gear line${x.lines === 1 ? "" : "s"} but no sections on this list.`;
  const units = lines.reduce((a, l) => a + l.qty, 0);
  const byStatus = (st: string) => lines.filter((l) => l.status === st).length;
  const ORDER = ["planned", "pulled", "packed", "loaded", "returned", "damaged"];
  const H = (sec?: string) => <><input type="hidden" name="event" value={id} />{sec && <input type="hidden" name="section" value={sec} />}</>;

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/warehouse" title="Gear list">
      <div className="head"><div>
        <Link href={`/events/${id}`} className="small mut">← {ev.name}</Link>
        <h1 style={{ marginTop: 6 }}>Gear list</h1>
        <p className="sub">{fmtDate(ev.start_date)}{ev.end_date !== ev.start_date ? ` – ${fmtDate(ev.end_date)}` : ""}{can ? "" : " · View only: the warehouse manager or a company admin makes changes."}</p>
      </div></div>
      <Flash msg={sp.msg} err={sp.err} />

      {scopeErr && <div className="flash err small" role="alert" data-testid="scope-error">Couldn&apos;t compare the gear list with the approved quote and changes. Refresh the page to try again.</div>}
      {scope.length > 0 && (
        <section className="box sec" data-testid="gear-scope" aria-labelledby="scope-h">
          <div className="bh"><h2 id="scope-h">Gear list vs approved scope</h2><span className="small mut">{plural(scope.length, "thing")} to check · nothing changes automatically</span></div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{scope.map((x, i) => <li key={i} data-testid={`scope-${x.kind}`}>{scopeText(x)}</li>)}</ul>
        </section>)}
      <div className="grid g2 sec">
        <section className="box" data-testid="gear-summary">
          <div className="bh"><h2>Summary</h2></div>
          <div className="kv small">
            <span className="mut">Sections</span><span>{sections.length}{empty ? ` · ${empty} still empty` : ""}</span>
            <span className="mut">Gear</span><span>{plural(new Set(lines.map((l) => l.item_id)).size, "item")} · {plural(units, "unit")}</span>
            <span className="mut">Needs a look</span><span>{flagged ? <span className="chip amber" data-testid="flag-count">{flagged}</span> : "Nothing"}</span>
            <span className="mut">Prep</span><span data-testid="prep-progress">{lines.length === 0 ? "Nothing to prep yet" : ORDER.filter((st) => byStatus(st)).map((st) => `${byStatus(st)} ${STATUS[st][0].toLowerCase()}`).join(" · ")}</span>
            <span className="mut">Short</span><span>{shorts.length ? <span className="chip red" data-testid="short-count">{plural(shorts.length, "item")}</span> : "Nothing short"}</span>
          </div>
        </section>
        <section className="box" data-testid="gear-window">
          <div className="bh"><h2>Gear hold</h2></div>
          <p className="small" style={{ margin: "0 0 8px" }}>Held from <b>{fmtDate(holdFrom)}</b> to <b>{fmtDate(holdTo)}</b> ({plural(prep, "prep day")} before, {plural(ret, "return day")} after). Other shows can't use this gear in that window.</p>
          {can && <form action={setWindow} className="inl">{H()}
            <label className="f short">Prep days<input name="prep" type="number" min={0} max={30} defaultValue={prep} data-testid="prep-days" /></label>
            <label className="f short">Return days<input name="return" type="number" min={0} max={30} defaultValue={ret} data-testid="return-days" /></label>
            <button className="btn sm" data-testid="save-window">Save</button></form>}
        </section>
      </div>

      {shorts.length > 0 && (
        <section className="box sec" data-testid="shortages">
          <div className="bh"><h2>Short for this show</h2></div>
          <table className="stack"><thead><tr><th>Item</th><th>Needed</th><th>Owned</th><th>On other shows</th><th>Short</th></tr></thead>
            <tbody>{shorts.map((a) => <tr key={a.item_id} data-testid="short-row"><td data-l="Item"><b>{a.item_name}</b></td><td data-l="Needed">{a.needed}</td><td data-l="Owned">{a.owned}</td><td data-l="On other shows">{a.elsewhere}</td><td data-l="Short"><span className="chip red">{a.short}</span></td></tr>)}</tbody></table>
          <div className="row small" style={{ gap: 10, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="mut">Rent these from another AV company, swap them, or lower quantities.</span>
            {can && <Link href={`/rentals?event=${id}`} className="btn sm pri" data-testid="request-rental">Request a rental</Link>}
          </div>
        </section>
      )}

      {rentals.length > 0 && (
        <section className="box sec" data-testid="show-rentals">
          <div className="bh"><h2>Rentals for this show</h2><Link href="/rentals" className="r small">Open Rentals</Link></div>
          <div className="list">{rentals.map((r) => (
            <div key={r.id} className="hrow small" data-testid="show-rental">
              <span>{r.rental_request_lines.reduce((a, l) => a + l.qty, 0)} units · {r.rental_request_lines.length} line{r.rental_request_lines.length === 1 ? "" : "s"}</span>
              <span>{rentalLine(r)}</span>
            </div>))}</div>
          {shorts.length === 0 && can && <p className="small mut" style={{ margin: "8px 0 0" }}>Need more? <Link href={`/rentals?event=${id}`}>Request another rental</Link>.</p>}
        </section>
      )}

      {sections.length === 0 && (
        <section className="box sec"><div className="empty" data-testid="gear-empty">{approved
          ? "No gear sections yet. Add one below."
          : "The gear list starts when the planner approves the quote: each quote line becomes a section here."}</div></section>
      )}

      {sections.map((x) => {
        const ls = lines.filter((l) => l.section_id === x.id).sort((a, b) => (itemName.get(a.item_id) ?? "").localeCompare(itemName.get(b.item_id) ?? ""));
        const locked = ls.some((l) => l.status !== "planned");
        return (
          <section key={x.id} id={`s-${x.id}`} className="box sec" data-testid="gear-section" data-label={x.label}>
            <div className="bh" style={{ flexWrap: "wrap" }}><h2>{x.label}</h2>
              <span className="chip">{x.source === "quote" ? `Quote line${x.quote_qty != null ? ` · qty ${Number(x.quote_qty)}` : ""}` : x.source === "change" ? "Approved change" : "Added by warehouse"}</span>
              {x.kit_id && <span className="chip blue" data-testid="kit-chip">Kit: {kitName.get(x.kit_id) ?? "kit"}</span>}
            </div>
            {x.flag && (
              <div className="flash" style={{ margin: "0 0 10px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }} data-testid="gear-flag">
                <span className="small">{x.flag === "change" ? "New from an approved change. Check what it needs." : `Filled in automatically from the ${kitName.get(x.kit_id ?? "") ?? ""} kit. Check it fits this show.`}</span>
                {can && <form action={clearFlag} style={{ marginLeft: "auto" }}>{H(x.id)}<button className="btn sm" data-testid="clear-flag">Mark reviewed</button></form>}
              </div>
            )}
            {x.suggested_kit && !x.kit_id && (
              <div className="flash ok" style={{ margin: "0 0 10px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }} data-testid="kit-suggestion">
                <span className="small">Suggested kit: <b>{kitName.get(x.suggested_kit)}</b> has the same name.</span>
                {can && <form action={applyKit} className="row" style={{ gap: 8, marginLeft: "auto", flexWrap: "wrap" }}>{H(x.id)}<input type="hidden" name="kit" value={x.suggested_kit} />
                  <label className="small chk"><input type="checkbox" name="remember" defaultChecked /> Remember for this quote line</label>
                  <button className="btn pri sm" data-testid="use-suggested">Use this kit</button></form>}
              </div>
            )}
            {ls.length === 0 ? <div className="empty small">No gear in this section yet.</div> : (
              <table className="stack" data-testid="gear-lines"><thead><tr><th>Item</th><th>Qty</th><th>Availability</th><th>Status</th>{can && <th></th>}</tr></thead>
                <tbody>{ls.map((l) => {
                  const a = av.get(l.item_id);
                  return (
                    <tr key={l.id} data-testid="gear-line" data-item={itemName.get(l.item_id)}>
                      <td data-l="Item"><b>{itemName.get(l.item_id)}</b>{l.note && <div className="small mut">{l.note}</div>}</td>
                      <td data-l="Qty">{can && l.status === "planned" ? (
                        <form action={setQty} className="row" style={{ gap: 6 }}>{H(x.id)}<input type="hidden" name="item" value={l.item_id} />
                          <input name="qty" type="number" min={0} max={10000} defaultValue={l.qty} aria-label={`Quantity of ${itemName.get(l.item_id)}`} style={{ width: 80 }} data-testid="line-qty" />
                          <button className="btn sm" data-testid="line-save">Save</button></form>) : l.qty}</td>
                      <td data-l="Availability" className="small">{a ? (a.short > 0
                        ? <span className="chip red" data-testid="line-short">{a.short} short</span>
                        : <span className="mut">{a.available} free{rentedQty.get(l.item_id) ? ` (${a.owned} owned + ${rentedQty.get(l.item_id)} rented)` : ` of ${a.owned}`}{a.needed > l.qty ? ` · ${a.needed} on this show` : ""}</span>) : null}</td>
                      <td data-l="Status"><span className={`chip ${STATUS[l.status]?.[1] ?? ""}`} data-testid="line-status">{STATUS[l.status]?.[0] ?? l.status}</span>
                        {can && <form action={setStatus} className="prep-form" data-testid="status-form">{H(x.id)}<input type="hidden" name="line" value={l.id} />
                          <select name="status" defaultValue={l.status} aria-label={`Prep status of ${itemName.get(l.item_id)}`} data-testid="status-select">{ORDER.map((st) => <option key={st} value={st}>{STATUS[st][0]}</option>)}</select>
                          <input name="note" maxLength={500} placeholder="Note (required if damaged)" aria-label="Note" data-testid="status-note" />
                          <button className="btn sm" data-testid="status-save">Update</button></form>}</td>
                      {can && <td data-l="">{l.status === "planned" && <form action={setQty}>{H(x.id)}<input type="hidden" name="item" value={l.item_id} /><input type="hidden" name="remove" value="1" />
                        <button className="btn sm ghost" data-testid="line-remove">Remove</button></form>}</td>}
                    </tr>);
                })}</tbody></table>
            )}
            {can && ls.length > 0 && (
              <div className="row small prep-bulk" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }} data-testid="section-bulk">
                <span className="mut">Mark all in this section:</span>
                {(["pulled", "packed", "loaded", "returned"] as const).map((st) => <form key={st} action={setSectionStatus}>{H(x.id)}<input type="hidden" name="status" value={st} />
                  <button className="btn sm" data-testid={`bulk-${st}`}>{STATUS[st][0]}</button></form>)}
              </div>
            )}
            {can && (
              <div className="grid g2" style={{ marginTop: 12, gap: 12 }}>
                <form action={addLine} className="inl" style={{ marginTop: 0 }} data-testid="add-line">{H(x.id)}
                  <label className="f">Add an item<select name="item" defaultValue="" data-testid="add-item"><option value="">Choose an item</option>{activeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.quantity} owned)</option>)}</select></label>
                  <label className="f short">Qty<input name="qty" type="number" min={1} max={10000} defaultValue={1} data-testid="add-qty" /></label>
                  <button className="btn sm" data-testid="add-line-btn">Add</button>
                </form>
                {kitList.length > 0 && <form action={applyKit} className="inl" style={{ marginTop: 0 }} data-testid="apply-kit">{H(x.id)}
                  <label className="f">Add a kit<select name="kit" defaultValue="" data-testid="kit-select"><option value="">Choose a kit</option>{kitList.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.kit_items.length} items)</option>)}</select></label>
                  <button className="btn sm" data-testid="apply-kit-btn">Add kit</button>
                  {x.source !== "manual" && <label className="small chk" style={{ flexBasis: "100%" }}><input type="checkbox" name="remember" defaultChecked={!x.kit_id} /> Remember for quote lines worded “{x.label}”</label>}
                </form>}
              </div>
            )}
            {can && (
              <div className="row small" style={{ gap: 16, marginTop: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                {ls.length > 0 && <details><summary data-testid="save-kit-open">Save this section as a kit</summary>
                  <form action={saveAsKit} className="inl">{H(x.id)}
                    <label className="f">Kit name<input name="name" defaultValue={x.label} maxLength={120} data-testid="save-kit-name" /></label>
                    <button className="btn sm" data-testid="save-kit-btn">Save kit</button></form></details>}
                <details><summary data-testid="delete-section-open">Delete section</summary>
                  {locked ? <p className="small mut" style={{ margin: "6px 0 0" }}>Some gear here is already pulled, so this section can&apos;t be deleted.</p> :
                  <form action={deleteSection} className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>{H(x.id)}
                    <label className="small chk"><input type="checkbox" name="confirm" data-testid="delete-section-confirm" /> Yes, delete “{x.label}” and its gear lines{x.source === "manual" ? "" : ". It won't come back from the quote"}.</label>
                    <button className="btn sm" data-testid="delete-section-btn">Delete</button></form>}</details>
              </div>
            )}
          </section>);
      })}

      {can && (
        <section className="box sec" data-testid="add-section">
          <div className="bh"><h2>Add a section</h2></div>
          <form action={addSection} className="inl" style={{ marginTop: 0 }}>{H()}
            <label className="f">Section name<input name="label" required maxLength={200} placeholder="e.g. Spares, Breakout room B" data-testid="section-label" /></label>
            <button className="btn sm" data-testid="add-section-btn">Add section</button></form>
          {activeItems.length === 0 && <p className="small mut" style={{ margin: "8px 0 0" }}>You have no inventory yet. <Link href="/warehouse">Add items on the Warehouse page</Link>.</p>}
        </section>
      )}
    </Shell>
  );
}
