import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { CAT, money } from "@/lib/memberships";
import type { Ads, Campaign } from "@/lib/ads";
import CreativeInput from "../../CreativeInput";
import { campaignStatus, duplicateCampaign, saveCampaign } from "../../actions";

type Report = { totals: { impressions: number; clicks: number; viewers: number; ctr: number }; spend: number | null;
  by_day: { day: string; impressions: number; clicks: number }[]; by_placement: { placement: string; impressions: number; clicks: number }[];
  by_category: { category: string; impressions: number; clicks: number }[] };
type Agreement = { id: string; title: string };

// How the ad looks to a free member (same markup as the live slot, not counted as an impression).
function Preview({ c, advertiser }: { c: Partial<Campaign>; advertiser: string }) {
  return (
    <aside className="ad-slot wide" aria-label="Preview">
      <span className="ad-label">Sponsored · {advertiser || "Advertiser"}</span>
      <div className="ad-body">
        {c.video_url ? <video className="ad-media" src={c.video_url} muted controls /> : (c.image_url || c.mobile_image_url) ? <img className="ad-media" src={c.image_url ?? c.mobile_image_url ?? ""} alt="" /> : null}
        <div className="ad-text"><div className="ad-top">{c.logo_url && <img src={c.logo_url} alt="" className="ad-logo" />}<b>{c.headline || "Your headline"}</b></div>
          {c.body && <p className="small" style={{ margin: "4px 0 0" }}>{c.body}</p>}<span className="qz-btn pri ad-cta">{c.cta_label || "Learn more"}</span></div>
      </div>
    </aside>
  );
}

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const isNew = id === "new";
  const { data, error } = await s.supabase.rpc("admin_ads");
  const a = data as Ads | null;
  const c = isNew ? undefined : a?.campaigns.find((x) => x.id === id);
  const [{ data: rep }, { data: advData }] = c ? await Promise.all([s.supabase.rpc("admin_campaign_report", { p_id: id }), s.supabase.rpc("admin_advertiser", { p_id: c.advertiser_id })])
    : [{ data: null }, { data: null }];
  const report = rep as Report | null;
  const agreements = ((advData as { agreements?: Agreement[] } | null)?.agreements ?? []);
  const shell = (x: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/ads" title="Campaign">
      <div className="head"><div><h1>{c ? c.name : "New campaign"}</h1><p className="sub">{c ? `${c.advertiser} · ${c.live ? "running now" : c.status}` : "Choose the advertiser, write the ad, pick where it shows and who it's for."}</p></div>
        <Link className="btn sm" href="/admin/ads">Advertising</Link></div>
      <Flash msg={sp.msg} err={sp.err} />{x}
    </Shell>);
  if (error || !a) return shell(<div className="empty">Your admin role doesn&apos;t include advertising.</div>);
  if (!isNew && !c) return shell(<div className="empty">Campaign not found.</div>);
  const tg = a.targets;
  return shell(<>
    {c && <section className="box sec sc-bar">
      <div style={{ flex: 1, minWidth: 220 }}><b>Status: <span className={`chip ${c.live ? "green" : c.status === "paused" ? "amber" : ""}`}>{c.live ? "Running" : c.status}</span></b>
        <div className="small mut">{c.status === "active" && !c.live ? "Active but not running: check the dates, the advertiser's approval, the impression cap or the budget." : "Runs only for free members, on the placements below."}</div></div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {c.status !== "active" && <form action={campaignStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="active" /><button className="qz-btn pri" data-testid="campaign-start"><LucideIcon name="play" /><span>{c.status === "paused" ? "Resume" : "Start"}</span></button></form>}
        {c.status === "active" && <form action={campaignStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="paused" /><button className="qz-btn">Pause</button></form>}
        <form action={duplicateCampaign}><input type="hidden" name="id" value={c.id} /><button className="qz-btn">Duplicate</button></form>
        {c.status !== "archived" && <form action={campaignStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="archived" /><button className="qz-btn">Archive</button></form>}
        <a className="qz-btn" href={`/admin/ads/report/${c.id}`}><LucideIcon name="external-link" /><span>Report (CSV)</span></a>
      </div>
    </section>}

    {c && report && <section className="box sec"><h2 style={{ marginTop: 0 }}>Results</h2>
      <div className="bt-grid"><div><span className="small mut">Impressions</span><b>{report.totals.impressions}</b></div><div><span className="small mut">Clicks</span><b>{report.totals.clicks}</b></div>
        <div><span className="small mut">CTR</span><b>{report.totals.ctr}%</b></div><div><span className="small mut">{c.pricing_model === "flat" ? "Unique viewers" : "Spend so far"}</span>
          <b>{c.pricing_model === "flat" ? report.totals.viewers : `${money(report.spend)}${c.budget ? ` of ${money(c.budget)}` : ""}`}</b></div></div>
      <div className="adm-ov-grid" style={{ marginTop: 12 }}>
        <table className="sc-table"><thead><tr><th>Placement</th><th>Views</th><th>Clicks</th></tr></thead><tbody>{report.by_placement.map((r) => <tr key={r.placement}><td>{a.placements.find((p) => p.key === r.placement)?.name ?? r.placement}</td><td>{r.impressions}</td><td>{r.clicks}</td></tr>)}
          {!report.by_placement.length && <tr><td colSpan={3} className="mut">No views yet.</td></tr>}</tbody></table>
        <table className="sc-table"><thead><tr><th>Audience</th><th>Views</th><th>Clicks</th></tr></thead><tbody>{report.by_category.map((r) => <tr key={r.category}><td>{CAT[r.category] ?? r.category}</td><td>{r.impressions}</td><td>{r.clicks}</td></tr>)}
          {!report.by_category.length && <tr><td colSpan={3} className="mut">No views yet.</td></tr>}</tbody></table>
        <table className="sc-table"><thead><tr><th>Day</th><th>Views</th><th>Clicks</th></tr></thead><tbody>{report.by_day.slice(-10).map((r) => <tr key={r.day}><td>{r.day}</td><td>{r.impressions}</td><td>{r.clicks}</td></tr>)}
          {!report.by_day.length && <tr><td colSpan={3} className="mut">No views yet.</td></tr>}</tbody></table>
      </div></section>}

    <section className="box sec"><h2 style={{ marginTop: 0 }}>Preview</h2><Preview c={c ?? {}} advertiser={c?.advertiser ?? ""} />
      <p className="small mut">Save to update the preview. Members on paid plans never see ads.</p></section>

    <section className="box sec"><h2 style={{ marginTop: 0 }}>{c ? "Edit campaign" : "Campaign details"}</h2>
      <form action={saveCampaign} className="form" data-testid="campaign-form">
        {c && <input type="hidden" name="id" value={c.id} />}
        <label className="f">Advertiser<select name="advertiser_id" defaultValue={c?.advertiser_id ?? sp.advertiser ?? ""} required><option value="">Choose…</option>
          {a.advertisers.map((x) => <option key={x.id} value={x.id}>{x.company}{x.status !== "approved" ? ` (${x.status})` : ""}</option>)}</select></label>
        {agreements.length > 0 && <label className="f">Agreement<select name="agreement_id" defaultValue={c?.agreement_id ?? ""}><option value="">None</option>{agreements.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label>}
        <label className="f">Campaign name (internal)<input name="name" required defaultValue={c?.name} maxLength={120} /></label>
        <label className="f">Headline<input name="headline" required defaultValue={c?.headline} maxLength={90} /></label>
        <label className="f full">Description<input name="body" defaultValue={c?.body ?? ""} maxLength={200} /></label>
        <label className="f">Button text<input name="cta_label" defaultValue={c?.cta_label ?? "Learn more"} maxLength={30} /></label>
        <label className="f">Destination (https://)<input name="url" type="url" required pattern="https://.*" defaultValue={c?.url ?? ""} /></label>
        <CreativeInput name="image_url" label="Banner (desktop)" kind="image" defaultValue={c?.image_url} />
        <CreativeInput name="mobile_image_url" label="Banner (mobile)" kind="image" defaultValue={c?.mobile_image_url} />
        <CreativeInput name="logo_url" label="Advertiser logo" kind="image" defaultValue={c?.logo_url} />
        <CreativeInput name="video_url" label="Video (optional, replaces the banner)" kind="video" defaultValue={c?.video_url} />
        <fieldset className="sc-perms full"><legend className="small">Placements</legend>
          {a.placements.map((p) => <label key={p.key} className="small"><input type="checkbox" name="placements" value={p.key} defaultChecked={c?.placements.includes(p.key)} disabled={!p.rendered} />
            {p.name} <span className="mut">({p.desktop_w}×{p.desktop_h} / {p.mobile_w}×{p.mobile_h}){!p.enabled ? " · placement off" : ""}{!p.rendered ? " · not on the site yet" : ""}</span></label>)}</fieldset>
        <label className="f">Starts<input name="starts_on" type="date" defaultValue={c?.starts_on ?? ""} /></label>
        <label className="f">Ends<input name="ends_on" type="date" defaultValue={c?.ends_on ?? ""} /></label>
        <label className="f">Priority (1 to 10)<input name="priority" type="number" min={1} max={10} defaultValue={c?.priority ?? 5} /></label>
        <label className="f">Rotation weight (1 to 100)<input name="weight" type="number" min={1} max={100} defaultValue={c?.weight ?? 10} /></label>
        <label className="f">Total impression limit<input name="max_impressions" type="number" min={1} defaultValue={c?.max_impressions ?? ""} /></label>
        <label className="f">Max per member per day<input name="freq_cap_day" type="number" min={1} max={50} defaultValue={c?.freq_cap_day ?? 3} /></label>
        <label className="f">Pricing<select name="pricing_model" defaultValue={c?.pricing_model ?? "flat"}><option value="flat">Flat (from the agreement)</option><option value="cpm">Per 1,000 impressions</option><option value="cpc">Per click</option></select></label>
        <label className="f">Rate ($)<input name="rate" type="number" min={0} step="0.01" defaultValue={c?.rate ?? 0} /></label>
        <label className="f">Budget ($, stops when reached)<input name="budget" type="number" min={0} step="0.01" defaultValue={c?.budget ?? ""} /></label>
        <fieldset className="sc-perms full"><legend className="small">Who sees it (nothing ticked = all free members). Only these business details are used; never personal or sensitive information.</legend>
          <div className="tg-grid">
            <div><b className="small">Account type</b>{Object.entries(CAT).filter(([k]) => k !== "internal").map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="t_cat" value={k} defaultChecked={c?.target_categories.includes(k)} /> {l}</label>)}</div>
            <div><b className="small">Plan</b><label className="small"><input type="checkbox" name="t_plan" value="none" defaultChecked={c?.target_plans.includes("none")} /> No plan yet</label>
              {(tg.plans ?? []).map((p) => <label key={p.code} className="small"><input type="checkbox" name="t_plan" value={p.code} defaultChecked={c?.target_plans.includes(p.code)} /> {p.name}</label>)}</div>
            <div><b className="small">AV department</b>{(tg.departments ?? []).map((d) => <label key={d.id} className="small"><input type="checkbox" name="t_dept" value={d.id} defaultChecked={c?.target_departments.includes(d.id)} /> {d.name}</label>)}</div>
          </div>
          <label className="f">Positions<select name="t_pos" multiple size={6} defaultValue={c?.target_positions ?? []}>{(tg.positions ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="f">Cities or states (comma list)<input name="t_markets" defaultValue={(c?.target_markets ?? []).join(", ")} placeholder="Chicago, IL" /></label>
          <label className="f">Company service categories (comma list)<input name="t_industries" defaultValue={(c?.target_industries ?? []).join(", ")} placeholder="Lighting, Staging and rigging" /></label>
        </fieldset>
        <div className="row full"><button className="btn sm pri" data-testid="campaign-save">{c ? "Save campaign" : "Create campaign (draft)"}</button><span className="small mut">Nothing is charged to the advertiser automatically.</span></div>
      </form>
    </section>
  </>);
}
