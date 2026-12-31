import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import SiteImageInput from "@/app/admin/content/landing/SiteImageInput";
import { COMPLETION, REQUIRED } from "@/lib/pro";
import { emailTechnician, saveCatalogCert, saveProfileConfig } from "./actions";
import { myAdmin } from "@/lib/admin";

// Technician profiles: moderation, verification badges, background checks, visibility limits, and the profile settings
// (default cover, required fields, completion items, paid-plan features, certification categories). Every change is audited.
type Row = { id: string; name: string; email: string; slug: string | null; city: string | null; visibility: string | null; cap: string | null; hidden: boolean;
  moderated_reason: string | null; verified: boolean; background: string; completion: number; portfolio: number; reports: number };
type Cfg = { default_cover: string | null; required_fields: string[]; completion_items: string[]; paid_features: string[]; free_portfolio_limit: number };
type Cert = { id: string; name: string; issuer: string | null; category: string; safety_sensitive: boolean; active: boolean };
const PAID: Record<string, string> = { public_link: "Public link (anyone with the link)", portfolio_video: "Video uploads in the portfolio", share_tools: "Share tools (QR code, PDF)" };
const VIEWS: [string, string][] = [["", "Members"], ["settings", "Profile settings"], ["certs", "Certification categories"]];

export default async function AdminProfiles({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const sb = s.supabase;
  const adm = await myAdmin();
  const canEmail = !!adm?.permissions.includes("communications");
  const view = sp.view === "settings" || sp.view === "certs" ? sp.view : "";
  const filter = ["reported", "hidden", "pending"].includes(sp.f ?? "") ? sp.f! : "";
  const [{ data, error }, { data: cfg }, { data: certs }] = await Promise.all([
    sb.rpc("admin_profiles", { p_q: sp.q ?? "", p_filter: filter }), sb.rpc("pro_config_public"),
    sb.from("av_certifications").select("id, name, issuer, category, safety_sensitive, active").order("category").order("name"),
  ]);
  const rows = (data ?? []) as Row[];
  const c = (cfg ?? { default_cover: null, required_fields: [], completion_items: [], paid_features: [], free_portfolio_limit: 12 }) as Cfg;
  const cats = [...new Set(((certs ?? []) as Cert[]).map((x) => x.category))].sort();
  const back = `/admin/profiles?${new URLSearchParams(Object.entries({ q: sp.q ?? "", f: filter }).filter(([, x]) => x) as [string, string][])}`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/profiles" title="Technician Profiles">
      <div className="head"><div><h1>Technician Profiles</h1><p className="sub">Moderation, verification badges and profile settings. Members can&apos;t give themselves badges; every change here is saved to the audit history with your reason.</p></div>
        <Link className="btn sm" href="/admin/support?kind=report">Open reports</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>{VIEWS.map(([k, l]) => <Link key={k} href={`/admin/profiles${k ? `?view=${k}` : ""}`} className={`btn sm ${view === k ? "pri" : ""}`}>{l}</Link>)}</div>
      {error ? <div className="empty">Your admin role doesn&apos;t include accounts, moderation, content or settings.</div> : view === "settings" ? (
        <form action={saveProfileConfig} className="box form" data-testid="profile-settings">
          <SiteImageInput name="default_cover" label="Default cover photo for new profiles" defaultValue={c.default_cover ?? ""} folder="profile-covers" />
          <fieldset className="full"><legend><b>Required before a profile can be shown to others</b></legend>
            {Object.entries(REQUIRED).map(([k, l]) => <label key={k} className="small" style={{ marginRight: 14 }}><input type="checkbox" name="required" value={k} defaultChecked={c.required_fields.includes(k)} /> {l}</label>)}</fieldset>
          <fieldset className="full"><legend><b>Counted in profile completion</b></legend>
            {Object.entries(COMPLETION).map(([k, [l]]) => <label key={k} className="small" style={{ marginRight: 14 }}><input type="checkbox" name="completion" value={k} defaultChecked={c.completion_items.includes(k)} /> {l}</label>)}</fieldset>
          <fieldset className="full"><legend><b>Paid-plan profile features</b> (free members don&apos;t get these)</legend>
            {Object.entries(PAID).map(([k, l]) => <label key={k} className="small" style={{ display: "block" }}><input type="checkbox" name="paid" value={k} defaultChecked={c.paid_features.includes(k)} /> {l}</label>)}</fieldset>
          <label className="f">Portfolio projects on free profiles<input type="number" name="free_portfolio_limit" min={0} max={200} defaultValue={c.free_portfolio_limit} /></label>
          <div className="full"><button className="btn pri">Save profile settings</button></div>
        </form>
      ) : view === "certs" ? (
        <section className="box">
          <p className="small mut" style={{ marginTop: 0 }}>The catalog members pick from when they upload a certification. Categories group them on profiles.</p>
          <div className="list">{((certs ?? []) as Cert[]).map((x) => (
            <form key={x.id} action={saveCatalogCert} className="hrow" style={{ gap: 8, flexWrap: "wrap" }}>
              <input type="hidden" name="id" value={x.id} />
              <input name="name" defaultValue={x.name} required aria-label="Name" style={{ flex: "2 1 180px" }} />
              <input name="issuer" defaultValue={x.issuer ?? ""} aria-label="Issuer" placeholder="Issuer" style={{ flex: "1 1 120px" }} />
              <select name="category" defaultValue={x.category} aria-label="Category">{cats.map((k) => <option key={k}>{k}</option>)}</select>
              <label className="small"><input type="checkbox" name="safety" defaultChecked={x.safety_sensitive} /> Safety</label>
              <label className="small"><input type="checkbox" name="active" defaultChecked={x.active} /> Active</label>
              <button className="btn sm">Save</button>
            </form>))}</div>
          <h3>Add a certification</h3>
          <form action={saveCatalogCert} className="form">
            <label className="f">Name<input name="name" required /></label><label className="f">Issuer<input name="issuer" /></label>
            <label className="f">Category<select name="category">{cats.map((k) => <option key={k}>{k}</option>)}<option value="__new">New category…</option></select></label>
            <label className="f">New category name<input name="new_category" placeholder="Only if New category" /></label>
            <label className="small"><input type="checkbox" name="safety" /> Safety-sensitive</label>
            <div className="full"><button className="btn pri">Add</button></div>
          </form>
        </section>
      ) : <>
        <form className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Name, email or profile link" aria-label="Search" />
          <select name="f" defaultValue={filter} aria-label="Filter"><option value="">All technicians</option><option value="reported">Open reports</option>
            <option value="hidden">Hidden or limited</option><option value="pending">Background check pending</option></select>
          <button className="btn sm">Search</button></form>
        {rows.length === 0 ? <div className="empty">No matching profiles.</div> : <div className="list" data-testid="admin-profiles">{rows.map((r) => (
          <div key={r.id} className="hrow" style={{ display: "block" }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <span><b>{r.name || "(no name)"}</b> <span className="small mut">{r.email}{r.city ? ` · ${r.city}` : ""} · {r.completion}% complete · {r.portfolio} projects</span></span>
              <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {r.verified && <span className="chip green">Verified account</span>}
                {r.background !== "none" && <span className={`chip ${r.background === "passed" ? "green" : "amber"}`}>Background {r.background}</span>}
                {r.hidden && <span className="chip red">Hidden</span>}{r.cap && <span className="chip amber">Limited: {r.cap}</span>}
                {r.reports > 0 && <Link className="chip red" href={`/admin/support?kind=report`}>{r.reports} report{r.reports === 1 ? "" : "s"}</Link>}
                <span className="chip">{r.visibility ?? "members"}</span>
                {r.slug && <Link className="btn sm" href={`/admin/profiles/${r.slug}`}>Open profile</Link>}
                {canEmail && r.email && <form action={emailTechnician}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="email" value={r.email} />
                  <button className="btn sm" type="submit">Email technician</button>
                </form>}</span>
            </div>
          </div>))}</div>}
      </>}
    </Shell>
  );
}

