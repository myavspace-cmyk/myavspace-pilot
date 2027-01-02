"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { DEFAULT_EMAIL_DESIGN, EDITORIAL_EMAIL_DESIGN, normalizeEmailDesign, emailDesignIssues, emailImageUrl,
  type EmailDesign } from "../../../../../supabase/functions/_shared/email-design";
import { AUTH_EMAILS, exportAuthEmail, type AuthEmailKey } from "../../../../../supabase/functions/_shared/email-auth-export";
import { renderTransactional, fillTemplate } from "@/lib/transactional-email";
import type { EmailType } from "@/lib/email";
import { saveEmailDesign } from "./actions";

const COLORS: [keyof EmailDesign, string][] = [
  ["background","Outer background"],["surface","Body background"],["header","Header background"],["headerText","Header text"],
  ["text","Body text"],["muted","Notes and footer text"],["button","Button background"],["footer","Footer background"],
];
const SIZES: ["width" | "radius" | "logoSize", string, number, number][] = [
  ["width","Email width",480,720],["radius","Corner radius",0,24],["logoSize","Logo height",16,80],
];
export default function DesignEditor({ designs, versions, types, appUrl, initialScope }: {
  designs: Record<string, unknown>; versions: Record<string, number>; types: EmailType[]; appUrl: string; initialScope?: string;
}) {
  const valid = (k?: string) => k === "global" || types.some(t => t.key === k);
  const [scope, setScope] = useState(valid(initialScope) ? initialScope! : "global");
  const initial = (k: string) => normalizeEmailDesign(designs[k] ?? designs.global ?? DEFAULT_EMAIL_DESIGN);
  const [d, setD] = useState<EmailDesign>(() => initial(valid(initialScope) ? initialScope! : "global"));
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [auth, setAuth] = useState<AuthEmailKey>("confirmation");
  const [copied, setCopied] = useState(false);
  const [dirty, setDirty] = useState(false);
  const change = <K extends keyof EmailDesign>(k: K, v: EmailDesign[K]) => { setD(old => ({ ...old, [k]: v })); setDirty(true); };
  const pick = (k: string) => {
    if (dirty && !window.confirm("Discard unsaved design changes?")) return;
    setScope(k); setD(initial(k)); setDirty(false);
  };
  const preset = (p: EmailDesign) => { setD({ ...p }); setDirty(true); };
  const t = types.find(x => x.key === scope) ?? types.find(x => x.key === "signup_admin") ?? types[0];
  const vars = { title: "New company joined: SC Visuals LLC", first_name: "Geovani" };
  const sample = useMemo(() => {
    const body = fillTemplate(t?.body ?? "Hi {{first_name}},\n\n{{title}}", vars, "Geovani", "MyAVSpace");
    return renderTransactional({ type: t?.key ?? "signup_admin", category: t?.category ?? "transaction",
      subject: fillTemplate(t?.subject ?? "{{title}}", vars, "Geovani", "MyAVSpace"), body,
      button: t?.button_label ?? "Review sign-ups", link: "/notifications", settings: { platform_name: "MyAVSpace" }, design: d }, appUrl).html;
  // The sample values are fixed for this preview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, t, appUrl]);
  const issues = emailDesignIssues(d);
  const badUrl = (!!d.logoUrl && !emailImageUrl(d.logoUrl)) || (!!d.bannerUrl && !emailImageUrl(d.bannerUrl));
  const authHtml = exportAuthEmail(auth, designs.global ?? DEFAULT_EMAIL_DESIGN, "https://myavspace.app");
  return <>
    <section className="box sec"><h2>Appearance</h2>
      <label className="f">Design scope<select value={scope} onChange={e => pick(e.target.value)}>
        <option value="global">Global default</option>{types.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select></label>
      <p className="small mut">{scope === "global" ? "Applies to app emails without an individual design." :
        designs[scope] ? "This template has its own saved design." : "This template inherits the global design until you save an override."}</p>
      {scope !== "global" && <p className="small"><Link href={"/admin/email#t-" + scope}>Edit this email’s subject, text and button label</Link></p>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={() => preset(DEFAULT_EMAIL_DESIGN)}>Classic preset</button>
        <button type="button" className="btn" onClick={() => preset(EDITORIAL_EMAIL_DESIGN)}>Editorial preset</button>
      </div>
    </section>
    <form action={saveEmailDesign} className="box sec form">
      <input type="hidden" name="scope" value={scope} /><input type="hidden" name="version" value={versions[scope] ?? 0} />
      <input type="hidden" name="design" value={JSON.stringify(d)} />
      <h2 className="full">Colors</h2>
      {COLORS.map(([key,label]) => <label className="f" key={key}>{label}<input type="color" value={String(d[key])}
        onChange={e => change(key, e.target.value)} /></label>)}
      <h2 className="full">Header and banner</h2>
      <label className="f full">Logo URL (optional HTTPS)<input type="url" maxLength={1500} value={d.logoUrl} onChange={e => change("logoUrl",e.target.value)} placeholder="Uses the platform header logo when empty" /></label>
      <label className="f full">Banner image URL (optional HTTPS)<input type="url" maxLength={1500} value={d.bannerUrl} onChange={e => change("bannerUrl",e.target.value)} /></label>
      <label className="f full">Banner description<input maxLength={200} value={d.bannerAlt} onChange={e => change("bannerAlt",e.target.value)} /></label>
      <label className="f row"><input type="checkbox" checked={d.showName} onChange={e => change("showName",e.target.checked)} style={{ width: "auto" }} /> Show platform name</label>
      <h2 className="full">Typography and layout</h2>
      <label className="f">Font<select value={d.font} onChange={e => change("font",e.target.value as EmailDesign["font"])}><option value="sans">Sans serif</option><option value="serif">Serif</option></select></label>
      <label className="f">Alignment<select value={d.align} onChange={e => change("align",e.target.value as EmailDesign["align"])}><option value="left">Left</option><option value="center">Center</option></select></label>
      {SIZES.map(([key,label,min,max]) => <label className="f" key={key}>{label} (px)<input type="number" min={min} max={max} value={d[key]} onChange={e => change(key,Number(e.target.value))} /></label>)}
      <label className="f full">Additional footer text<textarea maxLength={1000} value={d.footerNote} onChange={e => change("footerNote",e.target.value)} /></label>
      <p className="small mut full">Required security, preference and unsubscribe links remain protected. Designed marketing campaigns retain their selected colors and sections. The global logo, banner and footer note apply where the campaign has no replacement.</p>
      <div className="full"><h2>Live preview</h2><div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" onClick={() => setDevice("desktop")} aria-pressed={device === "desktop"}>Desktop</button>
        <button type="button" className="btn" onClick={() => setDevice("mobile")} aria-pressed={device === "mobile"}>Mobile</button></div>
        <iframe title="Email design preview" sandbox="" srcDoc={sample} style={{ width: "100%", maxWidth: device === "mobile" ? 375 : 760, height: 520, border: "1px solid #ccc", marginTop: 12 }} />
      </div>
      {(issues.length > 0 || badUrl) && <p className="full" role="alert">{issues.join(" ")} {badUrl && "Use public HTTPS image URLs."}</p>}
      <div className="row full" style={{ gap: 8 }}><button className="btn pri" disabled={!!issues.length || badUrl}>Save design</button>
        <button className="btn" name="reset" value="1" formNoValidate onClick={e => { if (!window.confirm("Reset this saved design?")) e.preventDefault(); }}>Restore inherited default</button></div>
      <p className="small mut full">Saving requires a fresh Super Admin sign-in. Changes apply to future app emails.</p>
    </form>
    <section className="box sec"><h2>Supabase Auth emails</h2>
      <p className="small mut">Export the saved global design for sign-in and security emails. Apply each HTML template in Supabase Authentication → Email Templates. Exporting does not publish it.</p>
      <label className="f">Security email<select value={auth} onChange={e => { setAuth(e.target.value as AuthEmailKey); setCopied(false); }}>
        {Object.keys(AUTH_EMAILS).map(k => <option key={k} value={k}>{AUTH_EMAILS[k as AuthEmailKey][0]}</option>)}
      </select></label>
      <iframe title="Security email preview" sandbox="" srcDoc={authHtml
        .replaceAll("{{ .ConfirmationURL }}", "https://myavspace.app/auth/preview")
        .replaceAll("{{ .Email }}", "alex@example.com").replaceAll("{{ .NewEmail }}", "new@example.com")
        .replaceAll("{{ .Token }}", "123456")} style={{ width: "100%", height: 420, border: "1px solid #ccc" }} />
      <textarea readOnly value={authHtml} rows={6} aria-label="Supabase template HTML" style={{ width: "100%" }} />
      <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(authHtml); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy HTML"}</button>
    </section>
  </>;
}
