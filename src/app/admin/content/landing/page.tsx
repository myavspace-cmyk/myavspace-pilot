import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { CATEGORY_PHOTOS, LIMITS, LOGIN_DEFAULT, categoriesOf, platformOf, type LandingContent } from "@/lib/landing";
import { PROVIDERS, configuredProviders } from "@/lib/auth-providers";
import SiteImageInput from "./SiteImageInput";
import { loadSuggestedCopy, publishLanding, restoreLanding, saveLanding, undoSuggestedCopy } from "./actions";

// Content Management > Landing page: edit the public page visitors see at "/", preview the draft, publish, restore old versions.
type A = { draft: LandingContent; version: number; updated_at: string; updated_by: string | null; published_at: string | null; published_by: string | null;
  unpublished_changes: boolean; versions: { version: number; at: string; by: string | null }[]; pages: string[] };
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "—");

export default async function LandingEditor({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, ready] = await Promise.all([s.supabase.rpc("admin_landing"), configuredProviders()]);
  const a = data as A | null;
  const d = a?.draft;
  const lg = { ...LOGIN_DEFAULT, ...(d?.login ?? {}) };
  const pf = d ? platformOf(d) : null;
  // Includes Warehouse Management when the saved draft predates it; saving the draft stores it.
  const cats = d ? categoriesOf(d) : [];
  const Show = ({ name, on, label = "Show this section" }: { name: string; on: boolean; label?: string }) =>
    <label className="f row small full" style={{ gap: 6 }}><input type="checkbox" name={name} value="1" defaultChecked={on} style={{ width: "auto" }} /> {label}</label>;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/content" title="Landing page">
      <div className="head"><div><h1>Landing page</h1><p className="sub">The public page visitors see at the MyAVSpace address before they sign in. Edit the draft, preview it, then publish.</p></div>
        <div className="row" style={{ gap: 8 }}><Link className="btn sm" href="/admin/content">All content</Link>
          <a className="btn sm" href="/admin/content/landing/preview" target="_blank" data-testid="landing-preview">Preview draft</a></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || !a || !d ? <div className="empty">Your admin role doesn&apos;t include content.</div> : <>
        <section className="box sec row" style={{ gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <p style={{ margin: 0 }}>Live: version {a.version}, published {when(a.published_at)}{a.published_by ? ` by ${a.published_by}` : ""}.
            {a.unpublished_changes ? <> <span className="chip amber">Draft has unpublished changes</span></> : <> <span className="chip green">Draft matches live</span></>}</p>
          <form action={publishLanding}><input type="hidden" name="was" value={a.updated_at ?? ""} /><button className="btn sm pri" disabled={!a.unpublished_changes} data-testid="landing-publish">Publish draft</button></form>
        </section>
        <section className="box sec" id="suggested" data-testid="suggested-box">
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Suggested platform copy</h2>
          <p className="small" style={{ margin: "0 0 8px" }}>Replaces only the <b>draft</b> hero headline, tagline and description, the Join text and benefits, and the network diagram labels.
            Pictures, screenshots, links and every other section stay as they are. Visitors see nothing until you publish, and the live version stays in Published versions.</p>
          {d.previous_copy ? <form action={undoSuggestedCopy} className="row" style={{ gap: 8 }}><input type="hidden" name="was" value={a.updated_at ?? ""} /><span className="chip amber">Suggested copy is in the draft</span>
            <button className="btn sm" data-testid="landing-undo-suggested">Undo suggested copy</button></form> : (
            <form action={loadSuggestedCopy} className="grid" style={{ gap: 8 }}><input type="hidden" name="was" value={a.updated_at ?? ""} />
              {a.unpublished_changes && <div className="flash err" role="alert" data-testid="suggested-warning">The draft has unpublished changes (last saved {when(a.updated_at)}{a.updated_by ? ` by ${a.updated_by}` : ""}).
                Loading suggested copy replaces that draft text. You can undo it afterwards, until the next save.</div>}
              {a.unpublished_changes && <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="confirm" value="1" required style={{ width: "auto" }} data-testid="suggested-confirm" /> Replace the draft&apos;s hero, Join and diagram text</label>}
              <div><button className="btn sm" data-testid="landing-suggested">Load suggested copy into the draft</button></div>
            </form>)}
        </section>
        <form action={saveLanding} className="grid" style={{ gap: 14 }}><input type="hidden" name="was" value={a.updated_at ?? ""} />
          <details className="box sec" open><summary><b>Hero (top of the page)</b></summary><div className="form" style={{ marginTop: 12 }}>
            <label className="f">Headline, line 1<input name="h_title1" required maxLength={40} defaultValue={d.hero.title1} /></label>
            <label className="f">Headline, line 2 (purple)<input name="h_title2" required maxLength={40} defaultValue={d.hero.title2} /></label>
            <label className="f">Tagline<input name="h_tagline" maxLength={80} defaultValue={d.hero.tagline} /></label>
            <label className="f full">Description<textarea name="h_body" rows={2} maxLength={300} defaultValue={d.hero.body} /></label>
            <SiteImageInput name="h_image" label="Page background photo (fixed behind the whole page with a dark overlay)" folder="hero" defaultValue={d.hero.image} />
            <label className="f">Photo description for screen readers<input name="h_image_alt" maxLength={160} defaultValue={d.hero.image_alt} /></label>
            <label className="f">Join button text<input name="h_join" maxLength={24} defaultValue={d.hero.join_label} /></label>
            <label className="f">Login button text<input name="h_login" maxLength={24} defaultValue={d.hero.login_label} /></label>
            <Show name="h_phones" on={d.hero.show_phones} label="Show the panel beside the headline" />
            <p className="small mut full" style={{ margin: 0 }}>With no screenshots, the panel shows an example show with fictional data. Screenshots you add (or added before as phone screens) show instead.</p>
            <SiteImageInput name="h_phone1" label="Screenshot 1 (optional)" folder="phones" defaultValue={d.hero.phone1_image} />
            <SiteImageInput name="h_phone2" label="Screenshot 2 (optional, shown after screenshot 1)" folder="phones" defaultValue={d.hero.phone2_image} />
          </div></details>

          {pf && <details className="box sec" data-testid="landing-platform"><summary><b>Pilot note, account types and show flow</b></summary><div className="form" style={{ marginTop: 12 }}>
            <Show name="p_show" on={pf.pilot.show} label="Show the pilot note under the hero" />
            <label className="f full">Pilot note<textarea name="p_text" rows={2} maxLength={LIMITS.text} defaultValue={pf.pilot.text} /></label>
            <Show name="r_show" on={pf.roles.show} label="Show the account types section" />
            <label className="f">Title<input name="r_title" maxLength={80} defaultValue={pf.roles.title} /></label>
            <label className="f full">Subtitle<input name="r_sub" maxLength={200} defaultValue={pf.roles.subtitle} /></label>
            <p className="small mut full" style={{ margin: 0 }}>List only what the app does today under benefits. Anything not built yet goes under &quot;Planned&quot;, which visitors see labelled as planned.</p>
            {pf.roles.cards.map((r) => <fieldset key={r.key} className="full" style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 12 }}>
              <legend className="small"><b>{r.title}</b></legend><div className="form">
                <label className="f">Title<input name={`r_${r.key}_title`} required maxLength={40} defaultValue={r.title} /></label>
                <Show name={`r_${r.key}_show`} on={r.show} label="Show this account type" />
                <label className="f full">Who it&apos;s for<input name={`r_${r.key}_who`} maxLength={160} defaultValue={r.who} /></label>
                <label className="f full">Benefits (one per line, up to {LIMITS.roleBenefits})<textarea name={`r_${r.key}_benefits`} rows={5} defaultValue={r.benefits.join("\n")} /></label>
                <label className="f full">Planned (one per line, up to {LIMITS.rolePlanned})<textarea name={`r_${r.key}_planned`} rows={2} defaultValue={r.planned.join("\n")} /></label>
              </div></fieldset>)}
            <Show name="w_show" on={pf.workflow.show} label="Show the show flow section" />
            <label className="f">Title<input name="w_title" maxLength={80} defaultValue={pf.workflow.title} /></label>
            <label className="f full">Subtitle<input name="w_sub" maxLength={200} defaultValue={pf.workflow.subtitle} /></label>
            {Array.from({ length: LIMITS.steps }, (_, i) => <fieldset key={i} className="full" style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 12 }}>
              <legend className="small"><b>Step {i + 1}</b>{i >= pf.workflow.steps.length ? " (blank = not shown)" : ""}</legend><div className="form">
                <label className="f">Title<input name={`w_${i}_title`} maxLength={60} defaultValue={pf.workflow.steps[i]?.title ?? ""} /></label>
                <label className="f full">Description<input name={`w_${i}_body`} maxLength={160} defaultValue={pf.workflow.steps[i]?.body ?? ""} /></label></div></fieldset>)}
            <label className="f full">Note under the steps<textarea name="w_note" rows={2} maxLength={LIMITS.text} defaultValue={pf.workflow.note} /></label>
          </div></details>}

          <details className="box sec"><summary><b>Promotional banner</b> {d.banner.show ? <span className="chip green">On</span> : <span className="chip">Off</span>}</summary><div className="form" style={{ marginTop: 12 }}>
            <Show name="b_show" on={d.banner.show} label="Show a banner above the page" />
            <label className="f full">Banner text<input name="b_text" maxLength={160} defaultValue={d.banner.text} /></label>
            <label className="f">Link (/page or https://…)<input name="b_link" maxLength={300} defaultValue={d.banner.link} /></label>
            <label className="f">Link text<input name="b_label" maxLength={30} defaultValue={d.banner.link_label} /></label>
          </div></details>

          <details className="box sec"><summary><b>Explore the Industry</b> ({cats.filter((c) => c.show).length} categories shown)</summary><div className="form" style={{ marginTop: 12 }}>
            <Show name="e_show" on={d.explore.show} />
            <label className="f">Title<input name="e_title" maxLength={60} defaultValue={d.explore.title} /></label>
            <label className="f">Subtitle<input name="e_sub" maxLength={140} defaultValue={d.explore.subtitle} /></label>
            <p className="small mut full" style={{ margin: 0 }}>A category without a link shows &quot;Coming soon&quot; and isn&apos;t clickable. Order: lower numbers show first. Leave a photo empty to use the built-in photograph for that category.</p>
            {cats.map((c, i) => <fieldset key={c.key} className="full" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12 }}>
              <legend className="small"><b>{c.title}</b>{!d.explore.categories.some((x) => x.key === c.key) && <> <span className="chip amber" data-testid="cat-new">New, saved with the draft</span></>}</legend>
              <div className="form">
                <label className="f">Title<input name={`cat_${c.key}_title`} required maxLength={40} defaultValue={c.title} /></label>
                <label className="f">Order<input name={`cat_${c.key}_order`} type="number" defaultValue={i + 1} min={1} max={20} /></label>
                <label className="f full">Description<input name={`cat_${c.key}_desc`} maxLength={200} defaultValue={c.desc} /></label>
                <label className="f">Link (/page or https://…; blank = coming soon)<input name={`cat_${c.key}_link`} maxLength={300} defaultValue={c.link} /></label>
                <Show name={`cat_${c.key}_show`} on={c.show} label="Show this category" />
                <SiteImageInput name={`cat_${c.key}_image`} label={CATEGORY_PHOTOS[c.key] ? "Photo (empty = built-in photograph)" : "Photo"} folder="categories" defaultValue={c.image} />
                <label className="f">Photo description<input name={`cat_${c.key}_alt`} maxLength={160} defaultValue={c.image_alt} /></label>
              </div></fieldset>)}
          </div></details>

          <details className="box sec"><summary><b>Industry network diagram and Join section</b></summary><div className="form" style={{ marginTop: 12 }}>
            <Show name="eco_show" on={d.ecosystem.show} label="Show the network diagram" />
            <label className="f full">Diagram labels (up to 8, one per line, clockwise from the top). Warehouse Management and one combined Transportation &amp; Logistics node are always shown: a label of just &quot;Transportation&quot; or &quot;Logistics&quot; is shown as Transportation &amp; Logistics, and a missing one is added.<textarea name="eco_nodes" rows={8} defaultValue={d.ecosystem.nodes.join("\n")} /></label>
            <Show name="j_show" on={d.join.show} label="Show the Join section" />
            <label className="f">Headline, line 1<input name="j_title1" maxLength={40} defaultValue={d.join.title1} /></label>
            <label className="f">Headline, line 2 (purple)<input name="j_title2" maxLength={40} defaultValue={d.join.title2} /></label>
            <label className="f full">Subheading<input name="j_sub" maxLength={120} defaultValue={d.join.subtitle} /></label>
            <label className="f full">Description<textarea name="j_body" rows={2} maxLength={300} defaultValue={d.join.body} /></label>
            <label className="f full">Benefits (one per line, up to 10)<textarea name="j_benefits" rows={6} defaultValue={d.join.benefits.join("\n")} /></label>
            <label className="f">Button text<input name="j_cta" maxLength={24} defaultValue={d.join.cta_label} /></label>
          </div></details>

          <details className="box sec"><summary><b>Photo strip</b></summary><div className="form" style={{ marginTop: 12 }}>
            <Show name="s_show" on={d.strip.show} />
            {d.strip.images.map((x, i) => <fieldset key={i} className="full" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12 }}>
              <legend className="small"><b>Picture {i + 1}</b></legend><div className="form">
                <SiteImageInput name={`s_${i}_image`} label="Photo (empty = built-in photograph matched to the label)" folder="strip" defaultValue={x.image} />
                <label className="f">Label<input name={`s_${i}_label`} maxLength={30} defaultValue={x.label} /></label>
                <label className="f">Photo description<input name={`s_${i}_alt`} maxLength={160} defaultValue={x.alt} /></label></div></fieldset>)}
          </div></details>

          <details className="box sec" id="login"><summary><b>Login page</b> <a href="/login" target="_blank" className="small">open the live login page</a></summary><div className="form" style={{ marginTop: 12 }}>
            <input type="hidden" name="l_image" value={lg.image} /><input type="hidden" name="l_dark" value={lg.darkness} />
            <SiteImageInput name="l_logo" label="Logo (blank = the standard white MyAVSpace logo). The login page background is plain black." folder="login" defaultValue={lg.logo} />
            <label className="f">Heading<input name="l_heading" required minLength={2} maxLength={60} defaultValue={lg.heading} /></label>
            <label className="f">Subtitle<input name="l_sub" maxLength={120} defaultValue={lg.subtitle} /></label>
            <label className="f">Footer slogan<input name="l_slogan" maxLength={80} defaultValue={lg.slogan} /></label>
            <fieldset className="sc-perms full"><legend className="small">Social sign-in buttons (each shows only when it&apos;s also set up in Supabase &gt; Authentication &gt; Providers)</legend>
              {PROVIDERS.map((p) => <label key={p.id} className="small"><input type="checkbox" name={`l_${p.id}`} value="1" defaultChecked={!!lg.providers?.[p.id]} /> {p.label}{" "}
                {ready[p.id] ? <span className="chip green">set up in Supabase</span> : <span className="chip amber">not set up in Supabase yet: hidden</span>}</label>)}</fieldset>
          </div></details>

          <details className="box sec"><summary><b>Footer</b></summary><div className="form" style={{ marginTop: 12 }}>
            <label className="f full">About MyAVSpace<textarea name="f_about" rows={2} maxLength={300} defaultValue={d.footer.about} /></label>
            <label className="f">Copyright holder<input name="f_copy" maxLength={60} defaultValue={d.footer.copyright} /></label>
            {["instagram", "linkedin", "facebook", "youtube"].map((k) => <label key={k} className="f">{k[0].toUpperCase() + k.slice(1)} (https://…, blank = hidden)<input name={`f_${k}`} maxLength={300} defaultValue={d.footer.social?.[k] ?? ""} /></label>)}
            <p className="small mut full" style={{ margin: 0 }}>&quot;About MyAVSpace&quot; and &quot;Advertise with MAVS&quot; links appear once you publish Public pages with the web addresses <b>about</b> and <b>advertise</b> in <Link href="/admin/content/new?kind=page">Content Management</Link>{a.pages.length ? ` (published now: ${a.pages.join(", ")})` : ""}. Contact links use the support email in <Link href="/admin/settings">Platform Settings</Link>.</p>
          </div></details>

          <div className="row" style={{ gap: 8 }}><button className="btn pri" data-testid="landing-save">Save draft</button>
            <span className="small mut">Saving doesn&apos;t change what visitors see. Last saved {when(a.updated_at)}{a.updated_by ? ` by ${a.updated_by}` : ""}.</span></div>
        </form>
        <section className="box sec" style={{ marginTop: 16 }}><h2 style={{ marginTop: 0 }}>Published versions</h2>
          <table className="sc-table small"><thead><tr><th>Version</th><th>Published</th><th></th></tr></thead><tbody>
            {a.versions.map((x) => <tr key={x.version}><td>v{x.version}{x.version === a.version ? " (live)" : ""}</td><td>{when(x.at)}{x.by ? ` · ${x.by}` : ""}</td>
              <td><form action={restoreLanding}><input type="hidden" name="version" value={x.version} /><input type="hidden" name="was" value={a.updated_at ?? ""} /><button className="btn sm">Copy into draft</button></form></td></tr>)}
          </tbody></table></section>
      </>}
    </Shell>
  );
}
