import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { redirect } from "next/navigation";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveItem, saveKit, deleteKit } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type Item = { id: string; name: string; department_id: string | null; quantity: number; notes: string | null; active: boolean };
type Kit = { id: string; name: string; notes: string | null; kit_items: { item_id: string; qty: number }[] };

export default async function Warehouse({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const prod = s.memberships.filter((m) => m.orgs.kind === "production");
  // One warehouse per production company; office staff of the first company that can see gear.
  let org: (typeof prod)[number] | undefined;
  for (const m of prod) { const { data } = await s.supabase.rpc("sees_gear", { p_org: m.org_id }); if (data) { org = m; break; } }
  if (!org) redirect("/");
  const P = org.org_id;
  const tab = sp.tab === "kits" ? "kits" : sp.tab === "short" ? "short" : "inventory";
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: manage }, { data: depts }, { data: itemsRaw, error: itemsErr }, { data: kitsRaw, error: kitsErr }, { data: matches }, { data: upcoming }] = await Promise.all([
    s.supabase.rpc("is_warehouse", { p_org: P }),
    s.supabase.from("av_departments").select("id, name").eq("active", true).order("display_order"),
    s.supabase.from("inventory_items").select("id, name, department_id, quantity, notes, active").eq("org_id", P).order("name"),
    s.supabase.from("kits").select("id, name, notes, kit_items(item_id, qty)").eq("org_id", P).order("name"),
    s.supabase.from("kit_matches").select("kit_id, label_norm").eq("org_id", P).order("label_norm"),
    s.supabase.from("events").select("id").eq("production_org", P).gte("end_date", today),
  ]);
  type Short = { event_id: string; event_name: string; start_date: string; item_id: string; item_name: string; needed: number; available: number; short: number };
  const { data: shortRaw, error: shortErr } = await s.supabase.rpc("warehouse_shortages", { p_org: P });
  const shorts = (shortRaw ?? []) as Short[];
  const shortShows = [...new Map(shorts.map((x) => [x.event_id, x])).values()];
  const items = (itemsRaw ?? []) as Item[];
  const kits = (kitsRaw ?? []) as unknown as Kit[];
  const ids = (upcoming ?? []).map((e) => e.id);
  const { data: lines } = ids.length ? await s.supabase.from("gear_lines").select("item_id, event_id").in("event_id", ids) : { data: [] };
  const showsFor = new Map<string, Set<string>>();
  for (const l of lines ?? []) { if (!showsFor.has(l.item_id)) showsFor.set(l.item_id, new Set()); showsFor.get(l.item_id)!.add(l.event_id); }
  const dn = new Map((depts ?? []).map((d) => [d.id, d.name]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const can = !!manage;

  // inventory filters
  const q = (sp.q ?? "").trim().toLowerCase();
  const show = sp.show === "retired" || sp.show === "all" ? sp.show : "active";
  const shownItems = items.filter((i) => (show === "all" || (show === "active") === i.active)
    && (!sp.dept || i.department_id === sp.dept) && (!q || `${i.name} ${i.notes ?? ""}`.toLowerCase().includes(q)));
  const edit = sp.edit ? items.find((i) => i.id === sp.edit) : undefined;
  const usedDepts = (depts ?? []).filter((d) => items.some((i) => i.department_id === d.id));

  // kit editor
  const kitEdit = can && sp.kit ? (sp.kit === "new" ? null : kits.find((k) => k.id === sp.kit) ?? null) : undefined;
  const kitRows = kitEdit === undefined ? [] : [...(kitEdit?.kit_items ?? [])];
  const extra = Math.min(Math.max(Number(sp.rows ?? 0) || 0, 0), 40);
  const rowCount = kitRows.length + Math.max(extra, kitRows.length ? 2 : 5);
  const activeItems = items.filter((i) => i.active);
  const kitHref = (k: string, rows?: number) => `/warehouse?tab=kits&kit=${k}${rows ? `&rows=${rows}` : ""}`;

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/warehouse" title="Warehouse">
      <div className="head"><div><h1>Warehouse</h1>
        <p className="sub">{org.orgs.name} · the gear you own and the kits you build from it.{can ? "" : " View only: the warehouse manager or a company admin makes changes."}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="tabs">
        <Link href="/warehouse" className={tab === "inventory" ? "on" : ""} data-testid="wtab-inventory">Inventory ({items.filter((i) => i.active).length})</Link>
        <Link href="/warehouse?tab=kits" className={tab === "kits" ? "on" : ""} data-testid="wtab-kits">Kits ({kits.length})</Link>
        <Link href="/warehouse?tab=short" className={tab === "short" ? "on" : ""} data-testid="wtab-short">Shortages ({shortShows.length})</Link>
      </div>

      {tab === "short" && (
        <section className="box sec" data-testid="shortages-tab">
          <div className="bh"><h2>Upcoming shows short on gear</h2></div>
          <p className="small mut" style={{ marginTop: 0 }}>Counted against everything you own and every other show holding the same gear on overlapping dates, including prep and return days.</p>
          {shortErr && <div className="flash err small" role="alert" data-testid="load-error">Couldn&apos;t check shortages. Refresh the page to try again.</div>}
          {!shortErr && shortShows.length === 0 && <div className="empty" data-testid="shortages-empty">Nothing is short on any upcoming show.</div>}
          {shortShows.map((sh) => {
            const rows = shorts.filter((x) => x.event_id === sh.event_id);
            return (
              <div key={sh.event_id} className="short-show" data-testid="short-show" data-name={sh.event_name}>
                <div className="hrow"><span><b>{sh.event_name}</b> <span className="small mut">· {fmtDate(sh.start_date)} · {rows.length} item{rows.length === 1 ? "" : "s"} short</span></span>
                  <span className="row" style={{ gap: 6 }}>{can && <Link href={`/rentals?event=${sh.event_id}`} className="btn sm pri" data-testid="short-rent">Request a rental</Link>}
                    <Link href={`/events/${sh.event_id}/gear`} className="btn sm" data-testid="short-open">Open gear list</Link></span></div>
                <table className="stack"><thead><tr><th>Item</th><th>Needed</th><th>Free for this show</th><th>Short</th></tr></thead>
                  <tbody>{rows.map((x) => <tr key={x.item_id} data-testid="short-item"><td data-l="Item">{x.item_name}</td><td data-l="Needed">{x.needed}</td><td data-l="Free for this show">{x.available}</td><td data-l="Short"><span className="chip red">{x.short}</span></td></tr>)}</tbody></table>
              </div>
            );
          })}
        </section>
      )}

      {tab === "inventory" && <>
        {can && (
          <section className="box sec" data-testid="item-form">
            <div className="bh"><h2>{edit ? `Edit ${edit.name}` : "Add an item"}</h2>{edit && <Link href="/warehouse" className="r small">Cancel</Link>}</div>
            <form action={saveItem} className="roster-filters" key={edit?.id ?? "new"}>
              <input type="hidden" name="org" value={P} />{edit && <input type="hidden" name="id" value={edit.id} />}
              <label className="f">Item name<input name="name" required maxLength={120} defaultValue={edit?.name} placeholder="e.g. Shure ULXD2 handheld" data-testid="item-name" /></label>
              <label className="f">Category<select name="department" defaultValue={edit?.department_id ?? ""} data-testid="item-dept"><option value="">No category</option>{(depts ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label className="f">Quantity owned<input name="quantity" type="number" min={0} max={100000} step={1} required defaultValue={edit?.quantity ?? 1} data-testid="item-qty" /></label>
              <label className="f">Notes<input name="notes" maxLength={1000} defaultValue={edit?.notes ?? ""} placeholder="Optional" data-testid="item-notes" /></label>
              {edit && <label className="small chk full"><input type="checkbox" name="active" defaultChecked={edit.active} data-testid="item-active" /> In use (untick to retire it; retired items are left out of new kits and gear lists)</label>}
              <div className="full"><button className="btn pri" data-testid="item-save">{edit ? "Save item" : "Add item"}</button></div>
            </form>
          </section>
        )}
        <form className="box sec roster-filters" action="/warehouse" data-testid="item-filters">
          <label className="f">Search<input name="q" defaultValue={sp.q ?? ""} placeholder="Item name or notes" aria-label="Search inventory" /></label>
          <label className="f">Category<select name="dept" defaultValue={sp.dept ?? ""}><option value="">Any</option>{usedDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
          <label className="f">Show<select name="show" defaultValue={show}><option value="active">In use</option><option value="retired">Retired</option><option value="all">All</option></select></label>
          <div><button className="btn sm">Filter</button></div>
        </form>
        <section className="box">
          <div className="bh"><h2>Inventory</h2><span className="r small mut">{shownItems.length} item{shownItems.length === 1 ? "" : "s"} · {shownItems.reduce((a, i) => a + i.quantity, 0)} units</span></div>
          {itemsErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load inventory. Refresh the page to try again.</div> : shownItems.length === 0 ? <div className="empty">{items.length === 0 ? (can ? "No items yet. Add your first item above." : "No inventory yet.") : "No items match these filters."}</div> : (
            <table className="stack" data-testid="inventory-table"><thead><tr><th>Item</th><th>Category</th><th>Owned</th><th>Upcoming shows</th><th>Notes</th>{can && <th></th>}</tr></thead>
              <tbody>{shownItems.map((i) => (
                <tr key={i.id} data-testid="item-row" data-name={i.name}>
                  <td data-l="Item"><b>{i.name}</b>{!i.active && <> <span className="chip">Retired</span></>}</td>
                  <td data-l="Category">{i.department_id ? dn.get(i.department_id) ?? "" : <span className="mut">None</span>}</td>
                  <td data-l="Owned">{i.quantity}</td>
                  <td data-l="Upcoming shows">{showsFor.get(i.id)?.size ?? 0}</td>
                  <td data-l="Notes" className="small">{i.notes}</td>
                  {can && <td data-l=""><Link className="btn sm" href={`/warehouse?edit=${i.id}`} data-testid="item-edit">Edit</Link></td>}
                </tr>))}</tbody></table>
          )}
        </section>
      </>}

      {tab === "kits" && <>
        {can && kitEdit === undefined && <div className="sec"><Link className="btn pri" href={kitHref("new")} data-testid="kit-new">New kit</Link></div>}
        {kitEdit !== undefined && (
          <section className="box sec" data-testid="kit-form">
            <div className="bh"><h2>{kitEdit ? `Edit ${kitEdit.name}` : "New kit"}</h2><Link href="/warehouse?tab=kits" className="r small">Cancel</Link></div>
            {activeItems.length === 0 ? <div className="empty">Add inventory items first, then build kits from them. <Link href="/warehouse">Go to Inventory</Link></div> : (
            <form action={saveKit} className="roster-filters">
              <input type="hidden" name="org" value={P} />{kitEdit && <input type="hidden" name="id" value={kitEdit.id} />}
              <input type="hidden" name="rows" value={rowCount} />
              <label className="f">Kit name<input name="name" required maxLength={120} defaultValue={kitEdit?.name} placeholder="Use your quote line wording, e.g. Main stage audio" data-testid="kit-name" /></label>
              <label className="f">Notes<input name="notes" maxLength={1000} defaultValue={kitEdit?.notes ?? ""} placeholder="Optional" /></label>
              <p className="small mut full" style={{ margin: 0 }}>Naming a kit like the quote line makes it the suggested kit when that line shows up on a quote.</p>
              {Array.from({ length: rowCount }, (_, n) => {
                const r = kitRows[n];
                const it = r ? itemById.get(r.item_id) : undefined;
                return (
                  <div key={n} className="full kit-line" data-testid="kit-row">
                    <label className="f item">{n === 0 ? "Item" : <span className="sr-only">Item {n + 1}</span>}
                      <select name={`item_${n}`} defaultValue={r?.item_id ?? ""} aria-label={`Item ${n + 1}`}><option value="">Choose an item</option>
                        {it && !it.active && <option value={it.id}>{it.name} (retired)</option>}
                        {activeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.quantity} owned)</option>)}</select></label>
                    <label className="f qty">{n === 0 ? "Quantity" : <span className="sr-only">Quantity {n + 1}</span>}
                      <input name={`qty_${n}`} type="number" min={0} max={10000} step={1} defaultValue={r?.qty ?? ""} aria-label={`Quantity ${n + 1}`} /></label>
                  </div>);
              })}
              <div className="full row" style={{ gap: 8 }}>
                <button className="btn pri" data-testid="kit-save">{kitEdit ? "Save kit" : "Create kit"}</button>
                <Link className="btn sm ghost" href={kitHref(sp.kit!, rowCount - kitRows.length + 5)} data-testid="kit-more-rows">More rows</Link>
              </div>
            </form>)}
          </section>
        )}
        <section className="box">
          <div className="bh"><h2>Kits</h2></div>
          {kitsErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load kits. Refresh the page to try again.</div> : kits.length === 0 ? <div className="empty">{can ? "No kits yet. A kit is a saved set of items, like everything for main stage audio." : "No kits yet."}</div> : (
            <div className="list">{kits.map((k) => {
              const m = (matches ?? []).filter((x) => x.kit_id === k.id);
              const units = k.kit_items.reduce((a, x) => a + x.qty, 0);
              return (
                <div key={k.id} className="dir-row" data-testid="kit-card" data-name={k.name}>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
                    <b>{k.name}</b><span className="small mut">{k.kit_items.length} item{k.kit_items.length === 1 ? "" : "s"} · {units} units</span>
                    {can && <span style={{ marginLeft: "auto" }} className="row"><Link className="btn sm" href={kitHref(k.id)} data-testid="kit-edit">Edit</Link></span>}
                  </div>
                  {k.notes && <p className="small mut" style={{ margin: "4px 0 0" }}>{k.notes}</p>}
                  <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {k.kit_items.map((x) => { const it = itemById.get(x.item_id); return <li key={x.item_id}>{x.qty} × {it?.name ?? "Unknown item"}{it && !it.active && <span className="mut"> (retired, skipped on new shows)</span>}</li>; })}
                  </ul>
                  {m.length > 0 && <p className="small" style={{ margin: "6px 0 0" }} data-testid="kit-matches">Fills in automatically for quote lines: {m.map((x) => <span key={x.label_norm} className="chip blue" style={{ marginRight: 4 }}>{x.label_norm}</span>)}</p>}
                  {can && <details className="small" style={{ marginTop: 6 }}><summary>Delete kit</summary>
                    <form action={deleteKit} className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                      <input type="hidden" name="id" value={k.id} /><input type="hidden" name="name" value={k.name} />
                      <label className="small chk"><input type="checkbox" name="confirm" data-testid="kit-delete-confirm" /> Yes, delete {k.name}. Shows that used it keep their gear.</label>
                      <button className="btn sm" data-testid="kit-delete">Delete</button>
                    </form></details>}
                </div>);
            })}</div>
          )}
        </section>
      </>}
    </Shell>
  );
}
