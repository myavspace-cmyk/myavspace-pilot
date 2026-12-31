"use client";
import { useState } from "react";
import { contrastIssues, decodeDesign, emptySection, encodeDesign, presets, previewUnsubscribe, renderMarketing, safeLink, type MarketingDesign } from "@/lib/marketing-design";
import type { PreviewContext } from "@/lib/marketing-preview";

type Props = { body?: string | null; subject?: string; link?: string | null; button?: string | null; ctx: PreviewContext };
// ctx: the real site address and platform settings, so the preview matches what the email worker sends.
export default function MarketingDesignEditor({ body, subject = "", link = "/", button = "Open MyAVSpace", ctx }: Props) {
  const [design, setDesign] = useState<MarketingDesign>(() => decodeDesign(body ?? "") ?? structuredClone(presets.weekly.design));
  const [title, setTitle] = useState(subject);
  const [url, setUrl] = useState(link || "/");
  const [label, setLabel] = useState(button || "Open MyAVSpace");
  const [preset, setPreset] = useState("weekly");
  const [mobile, setMobile] = useState(false);
  const encoded = encodeDesign(design);
  const preview = renderMarketing(design, { appUrl: ctx.appUrl, name: ctx.name, subject: title, button: label, link: url, first: "Alex",
    unsubscribe: previewUnsubscribe(ctx.appUrl), address: ctx.address, support: ctx.support });
  const issues = contrastIssues(design);
  const change = <K extends keyof MarketingDesign>(key: K, value: MarketingDesign[K]) => setDesign((d) => ({ ...d, [key]: value }));
  const updateSection = (index: number, key: keyof MarketingDesign["sections"][number], value: string) =>
    change("sections", design.sections.map((s, i) => i === index ? { ...s, [key]: value } : s));
  return <div className="full" style={{ display: "grid", gap: 18 }}>
    <input type="hidden" name="body" value={encoded} />
    <div className="box sec">
      <h2>Design settings</h2>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="f">Starting design<select value={preset} onChange={(e) => setPreset(e.target.value)}>
          {Object.entries(presets).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <button type="button" className="btn sm" onClick={() => { if (window.confirm("Replace the current design content with this starting design?")) setDesign(structuredClone(presets[preset].design)); }}>Apply design</button>
      </div>
      <div className="form" style={{ marginTop: 12 }}>
        <label className="f full">Email subject<input name="subject" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {([["accent", "Accent and buttons"], ["header", "Header"], ["background", "Background"], ["text", "Text"]] as const).map(([k, l]) =>
          <label key={k} className="f">{l}<input type="color" value={design[k]} onChange={(e) => change(k, e.target.value)} /></label>)}
        <label className="f full">Headline<input value={design.headline} maxLength={160} required onChange={(e) => change("headline", e.target.value)} /></label>
        <label className="f full">Introduction<textarea rows={4} maxLength={2000} value={design.intro} onChange={(e) => change("intro", e.target.value)} /></label>
        <label className="f">Banner image URL (HTTPS)<input type="url" maxLength={1500} value={design.banner} onChange={(e) => { e.target.setCustomValidity(e.target.value && !safeLink(e.target.value, true) ? "Use a public HTTPS image URL." : ""); change("banner", e.target.value); }} /></label>
        <label className="f">Image description<input maxLength={200} value={design.bannerAlt} onChange={(e) => change("bannerAlt", e.target.value)} /></label>
        <label className="f">Main button text<input name="link_label" maxLength={40} value={label} required onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="f">Main button link<input name="link_url" maxLength={1500} value={url} required onChange={(e) => { e.target.setCustomValidity(e.target.value && !safeLink(e.target.value) ? "Use an HTTPS URL or app path." : ""); setUrl(e.target.value); }} placeholder="/messages or https://..." /></label>
      </div>
    </div>
    <div className="box sec">
      <h2>Newsletter sections</h2>
      {design.sections.map((s, i) => <fieldset key={i} className="form" style={{ marginBottom: 12 }}>
        <legend>Section {i + 1}</legend>
        <label className="f full">Heading<input maxLength={160} value={s.heading} onChange={(e) => updateSection(i, "heading", e.target.value)} /></label>
        <label className="f full">Text<textarea rows={4} maxLength={3000} value={s.text} onChange={(e) => updateSection(i, "text", e.target.value)} /></label>
        <label className="f">Button label (optional)<input maxLength={40} value={s.label} onChange={(e) => updateSection(i, "label", e.target.value)} /></label>
        <label className="f">Button link (optional)<input maxLength={1500} value={s.url} onChange={(e) => { e.target.setCustomValidity(e.target.value && !safeLink(e.target.value) ? "Use an HTTPS URL or app path." : ""); updateSection(i, "url", e.target.value); }} /></label>
        <button type="button" className="btn sm" onClick={() => change("sections", design.sections.filter((_, n) => n !== i))}>Remove section</button>
      </fieldset>)}
      <button type="button" className="btn sm" disabled={design.sections.length >= 6} onClick={() => change("sections", [...design.sections, emptySection()])}>Add section</button>
      <label className="f full" style={{ marginTop: 12 }}>Footer note (optional)<textarea rows={2} maxLength={1000} value={design.footer} onChange={(e) => change("footer", e.target.value)} /></label>
      <p className="small mut">Marketing emails include preference and unsubscribe links automatically. Use public HTTPS images. Preview uses a sample name.</p>
    </div>
    <div className="box sec">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}><h2>Live email preview</h2>
        <div className="row"><button type="button" className={mobile ? "btn sm" : "btn sm pri"} onClick={() => setMobile(false)}>Desktop</button>
          <button type="button" className={mobile ? "btn sm pri" : "btn sm"} onClick={() => setMobile(true)}>Mobile</button></div></div>
      <div style={{ display: "flex", justifyContent: "center" }}><iframe title="Marketing email preview" sandbox="" srcDoc={preview.html}
        style={{ width: "100%", maxWidth: mobile ? 375 : 720, height: 650, border: "1px solid #d5cedd", borderRadius: 8, background: "white" }} /></div>
      {encoded.length > 19000 && <p className="flash err">Design is too long. Shorten the text before saving.</p>}
      {issues.map((m) => <p key={m} className="flash err" data-testid="design-contrast">{m}</p>)}
      {!ctx.address && <p className="flash err" data-testid="design-no-address">Marketing emails must include a postal address. Add the mailing address in Admin → Settings before sending.</p>}
    </div>
  </div>;
}
