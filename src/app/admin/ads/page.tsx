import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { money } from "@/lib/memberships";
import { saveAdvertiser, savePackage, savePlacement } from "./actions";
import type { Ads } from "@/lib/ads";
import { MODEL } from "@/lib/ads";

// Advertising Management Center. Ads reach free members only, always labelled "Sponsored". No automatic advertiser charges.
export default async function AdsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/ads" title="Advertising">
      <div className="head"><div><h1>Advertising</h1><p className="sub">Advertisers, campaigns, placements and results. Ads show to free members only and are always labelled Sponsored.</p></div>
        <Link className="qz-btn pri" href="/admin/ads/campaigns/new"><LucideIcon name="package" /><span>New campaign</span></Link></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const { data, error } = await s.supabase.rpc("admin_ads");
  if (error || !data) return shell(<div className="empty">Your admin role doesn&apos;t include advertising.</div>);
  const a = data as Ads;
  const t = a.totals;
  const ctr = t.impressions30 ? ((t.clicks30 * 100) / t.impressions30).toFixed(2) : "0.00";
  return shell(<>
    <div className="sc-stats">
      <div className="sc-stat"><LucideIcon name="presentation" /><b>{a.campaigns.filter((c) => c.live).length}</b><span>Campaigns running now</span></div>
      <div className="sc-stat"><LucideIcon name="users" /><b>{t.impressions30.toLocaleString()}</b><span>Impressions (30 days)</span></div>
      <div className="sc-stat"><LucideIcon name="circle-check" /><b>{t.clicks30} · {ctr}%</b><span>Clicks and CTR (30 days)</span></div>
      <div className="sc-stat"><LucideIcon name="award" /><b>{money(t.booked)}</b><span>Booked · {money(t.paid)} received</span></div>
    </div>

    <section className="box sec" id="campaigns"><h2 style={{ marginTop: 0 }}>Campaigns</h2>
      <div className="sc-scroll"><table className="sc-table" data-testid="ad-campaigns"><thead><tr><th>Campaign</th><th>Advertiser</th><th>Status</th><th>Dates</th><th>Impressions</th><th>Clicks</th><th>CTR</th></tr></thead><tbody>
        {a.campaigns.map((c) => <tr key={c.id}><td><Link href={`/admin/ads/campaigns/${c.id}`}><b>{c.name}</b></Link><div className="small mut">{c.placements.length} placement{c.placements.length === 1 ? "" : "s"}</div></td>
          <td>{c.advertiser}</td>
          <td><span className={`chip ${c.live ? "green" : c.status === "paused" ? "amber" : ""}`}>{c.live ? "Running" : c.status === "active" ? "Active (not running)" : c.status}</span></td>
          <td className="small">{c.starts_on ?? "Now"} → {c.ends_on ?? "open"}</td><td>{c.stats.impressions}</td><td>{c.stats.clicks}</td><td>{c.stats.ctr}%</td></tr>)}
        {!a.campaigns.length && <tr><td colSpan={7} className="mut">No campaigns yet. Add an advertiser, then create a campaign.</td></tr>}
      </tbody></table></div>
    </section>

    <section className="box sec" id="advertisers"><h2 style={{ marginTop: 0 }}>Advertisers</h2>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Company</th><th>Status</th><th>Campaigns</th><th>Booked</th><th>Outstanding</th></tr></thead><tbody>
        {a.advertisers.map((x) => <tr key={x.id}><td><Link href={`/admin/ads/advertisers/${x.id}`}><b>{x.company}</b></Link><div className="small mut">{x.industry ?? ""}</div></td>
          <td><span className={`chip ${x.status === "approved" ? "green" : x.status === "pending" ? "amber" : "red"}`}>{x.status}</span></td><td>{x.campaigns}</td><td>{money(x.booked)}</td><td>{money(x.outstanding)}</td></tr>)}
        {!a.advertisers.length && <tr><td colSpan={5} className="mut">No advertisers yet.</td></tr>}
      </tbody></table></div>
      <details className="acct" style={{ marginTop: 10 }}><summary className="acct-sum"><b><LucideIcon name="user-plus" size={16} /> Add an advertiser</b></summary>
        <div className="acct-body"><form action={saveAdvertiser} className="form">
          <label className="f">Company<input name="company" required maxLength={160} /></label>
          <label className="f">Industry<input name="industry" maxLength={80} placeholder="Equipment rental, training…" /></label>
          <label className="f">Website<input name="website" type="url" placeholder="https://" /></label>
          <label className="f">Billing email<input name="billing_email" type="email" /></label>
          <label className="f full">Notes<input name="notes" maxLength={600} /></label>
          <div className="row full"><button className="btn sm pri" data-testid="advertiser-add">Add advertiser</button></div></form></div></details>
    </section>

    <section className="box sec" id="placements"><h2 style={{ marginTop: 0 }}>Placements</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Where ads can appear. Sizes are guidance for creatives (desktop and mobile). Off means nothing shows there.</p>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Placement</th><th>On</th><th>Desktop (w × h)</th><th>Mobile (w × h)</th><th>30 days</th><th></th></tr></thead><tbody>
        {a.placements.map((p) => <tr key={p.key}><td colSpan={6} style={{ padding: 0 }}>
          <form action={savePlacement} className="plc-row"><input type="hidden" name="key" value={p.key} />
            <span><input name="name" defaultValue={p.name} aria-label="Placement name" /><span className="small mut">{p.description}{!p.rendered ? " · not on the site yet" : ""}</span></span>
            <label className="small"><input type="checkbox" name="enabled" value="1" defaultChecked={p.enabled} style={{ width: "auto" }} /> On</label>
            <span className="plc-size"><input name="dw" type="number" defaultValue={p.desktop_w ?? ""} aria-label="Desktop width" /> × <input name="dh" type="number" defaultValue={p.desktop_h ?? ""} aria-label="Desktop height" /></span>
            <span className="plc-size"><input name="mw" type="number" defaultValue={p.mobile_w ?? ""} aria-label="Mobile width" /> × <input name="mh" type="number" defaultValue={p.mobile_h ?? ""} aria-label="Mobile height" /></span>
            <span className="small">{p.impressions30} views · {p.clicks30} clicks</span>
            <button className="btn sm">Save</button></form></td></tr>)}
      </tbody></table></div>
    </section>

    <section className="box sec" id="packages"><h2 style={{ marginTop: 0 }}>Packages and pricing</h2>
      <div className="sc-list">{a.packages.map((p) => <details key={p.id} className="acct"><summary className="acct-sum"><span className="acct-who"><b>{p.name}</b><span className="small mut" style={{ display: "block" }}>{MODEL[p.model]} · {money(p.price)}</span></span>
        <span className="acct-chips"><span className={`chip ${p.active ? "green" : ""}`}>{p.active ? "Offered" : "Off"}</span></span></summary>
        <div className="acct-body"><PackageForm p={p} placements={a.placements} /></div></details>)}
        {!a.packages.length && <p className="small mut">No packages yet.</p>}</div>
      <details className="acct" style={{ marginTop: 10 }}><summary className="acct-sum"><b><LucideIcon name="package" size={16} /> New package</b></summary>
        <div className="acct-body"><PackageForm placements={a.placements} /></div></details>
    </section>
  </>);
}

function PackageForm({ p, placements }: { p?: Ads["packages"][number]; placements: Ads["placements"] }) {
  return (
    <form action={savePackage} className="form">{p && <input type="hidden" name="id" value={p.id} />}
      <label className="f">Name<input name="name" required defaultValue={p?.name} maxLength={80} /></label>
      <label className="f">Pricing<select name="model" defaultValue={p?.model ?? "monthly"}>{Object.entries(MODEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="f">Price ($)<input name="price" type="number" min={0} step="0.01" required defaultValue={p?.price ?? ""} /></label>
      <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="active" value="1" defaultChecked={p?.active ?? true} style={{ width: "auto" }} /> Offered</label>
      <label className="f full">Description<input name="description" defaultValue={p?.description ?? ""} maxLength={300} /></label>
      <fieldset className="sc-perms full"><legend className="small">Placements included</legend>
        {placements.map((x) => <label key={x.key} className="small"><input type="checkbox" name="placements" value={x.key} defaultChecked={p?.placements.includes(x.key)} /> {x.name}</label>)}</fieldset>
      <div className="row full"><button className="btn sm pri">Save package</button></div>
    </form>
  );
}
