"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DEFAULT_EMAIL_DESIGN, EDITORIAL_EMAIL_DESIGN, BLOCK_TYPES, newEmailBlock, normalizeEmailDesign,
  emailDesignIssues, emailImageUrl, type EmailDesign, type EmailBlock, type BlockType } from "../../../../../supabase/functions/_shared/email-design";
import { STUDIO_LAYOUTS } from "../../../../../supabase/functions/_shared/email-studio-layouts";
import { AUTH_EMAILS, exportAuthEmail, type AuthEmailKey } from "../../../../../supabase/functions/_shared/email-auth-export";
import { fillTemplate, renderTransactional } from "@/lib/transactional-email";
import type { EmailType } from "@/lib/email";
import { changeStudioDraft, saveStudio, testStudio, uploadStudioAsset } from "./actions";

type Draft = { id: string; scope: string; expected_version: number; design: unknown; status: string; publish_at: string | null; created_at: string };
type History = { scope: string; version: number; design: unknown; saved_at: string };
type Asset = { id: string; name: string; mime: string; created_at: string };
export type StudioState = { designs: Record<string,unknown>; versions: Record<string,number>; drafts: Draft[]; history: History[]; assets: Asset[] };
type Tab = "brand" | "builder" | "publish";
const COLORS: [keyof EmailDesign,string][] = [["background","Outer background"],["surface","Body background"],["header","Header background"],
  ["headerText","Header text"],["text","Body text"],["muted","Footer and notes"],["button","Button"],["footer","Footer background"]];
const LABELS: Record<BlockType,string> = { message: "Message", action: "Primary button", heading: "Heading", text: "Text",
  image: "Image", divider: "Divider", card: "Card", button: "Link button" };
const assetUrl = (id: string) => "https://myavspace.app/api/email-assets/" + id;
const time = (s: string) => new Date(s).toLocaleString();
const palettes = [
  { label: "MyAVSpace", design: DEFAULT_EMAIL_DESIGN }, { label: "Editorial", design: EDITORIAL_EMAIL_DESIGN },
  { label: "Midnight", design: { ...DEFAULT_EMAIL_DESIGN, header: "#0b172b", button: "#254e9b" } },
  { label: "Warm", design: { ...EDITORIAL_EMAIL_DESIGN, header: "#f4ece1", button: "#714728", text: "#30231c" } },
];

export default function EmailStudio({ state, types, appUrl, settings, initialScope }: {
  state: StudioState; types: EmailType[]; appUrl: string; settings: Record<string,string>; initialScope?: string;
}) {
  const router = useRouter();
  const valid = (k?: string) => k === "global" || types.some(t => t.key === k);
  const initial = valid(initialScope) ? initialScope! : "global";
  const designFor = (k: string) => normalizeEmailDesign(state.designs[k] ?? state.designs.global);
  const [scope, setScope] = useState(initial);
  const [version, setVersion] = useState(state.versions[initial] ?? 0);
  const [d, setD] = useState<EmailDesign>(() => designFor(initial));
  const [tab, setTab] = useState<Tab>("builder");
  const [device, setDevice] = useState<"desktop"|"mobile">("desktop");
  const [mode, setMode] = useState<"light"|"dark">("light");
  const [target, setTarget] = useState("banner");
  const [auth, setAuth] = useState<AuthEmailKey>("confirmation");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [when, setWhen] = useState("");
  const [drag, setDrag] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const selected = types.find(t => t.key === scope) ?? types.find(t => t.key === "signup_admin") ?? types[0];
  const platform = settings.platform_name || "MyAVSpace";
  const preview = useMemo(() => {
    const vars = { title: "New company joined: SC Visuals LLC", inviter: "Jordan Lee", org: "SC Visuals LLC", amount: "$1,250", due: "Jan 15", items: "- Sample update" };
    return renderTransactional({ type: selected?.key ?? "signup_admin", category: selected?.category ?? "transaction",
      subject: fillTemplate(selected?.subject ?? "{{title}}", vars, "Geovani", platform),
      body: fillTemplate(selected?.body ?? "Hi {{first_name}},\n\n{{title}}", vars, "Geovani", platform),
      button: selected?.button_label ?? "Review sign-ups", link: "/notifications", settings, design: d }, appUrl);
  }, [d, selected, platform, settings, appUrl]);
  const issues = emailDesignIssues(d);
  if ((d.logoUrl && !emailImageUrl(d.logoUrl)) || (d.bannerUrl && !emailImageUrl(d.bannerUrl))) issues.push("Use HTTPS image URLs.");
  for (const b of d.blocks) {
    if (b.type === "image" && (!emailImageUrl(b.url) || !b.alt.trim())) issues.push("Images need a URL and description.");
    if (b.type === "button" && (!/^\/(?![\/\\])[^\s\\]*$/.test(b.url) || !b.label.trim())) issues.push("Link buttons need an app path and label.");
  }
  const change = <K extends keyof EmailDesign>(k: K, v: EmailDesign[K]) => { setD(old => ({ ...old, [k]: v })); setDirty(true); };
  const switchScope = (k: string) => {
    if (!valid(k) || (dirty && !window.confirm("Discard unsaved changes?"))) return false;
    setScope(k); setVersion(state.versions[k] ?? 0); setD(designFor(k)); setDirty(false); setNotice(""); return true;
  };
  const load = (design: unknown, v: number, k: string) => {
    if (dirty && !window.confirm("Replace unsaved changes?")) return;
    setScope(k); setVersion(v); setD(normalizeEmailDesign(design)); setDirty(true); setTab("builder"); setNotice("Loaded into the editor. Save or publish to apply.");
  };
  const updateBlock = (id: string, patch: Partial<EmailBlock>) => change("blocks", d.blocks.map(b => b.id === id ? { ...b, ...patch } : b));
  const move = (id: string, dest: number) => {
    const list = [...d.blocks], from = list.findIndex(b => b.id === id);
    if (from < 0 || dest < 0 || dest >= list.length || from === dest) return;
    const [b] = list.splice(from, 1); list.splice(dest, 0, b); change("blocks", list);
  };
  const add = (type: BlockType) => {
    if (d.blocks.length >= 12 || type === "message" || type === "action") return;
    change("blocks", [...d.blocks, newEmailBlock(type, crypto.randomUUID())]);
  };
  const applyAsset = (url: string) => {
    if (target === "logo") change("logoUrl", url);
    else if (target === "banner") change("bannerUrl", url);
    else updateBlock(target, { url });
    setNotice("Image selected. Save or publish to apply.");
  };
  const run = (fn: () => Promise<{ok:boolean; error?:string; id?:string; url?:string}>, success: string, after?: (r: {id?:string;url?:string}) => void) => {
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) { setNotice(r.error || "Could not complete the request."); return; }
        setNotice(success); after?.(r); router.refresh();
      } catch { setNotice("Could not complete the request. Try again."); }
    });
  };
  const save = (kind: "draft"|"publish"|"schedule") => {
    if (issues.length) return;
    if (kind === "publish" && !window.confirm("Publish this design for future emails?")) return;
    let at: string | undefined;
    if (kind === "schedule") {
      const date = new Date(when);
      if (!when || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) { setNotice("Choose a future date and time."); return; }
      at = date.toISOString();
    }
    run(() => saveStudio(scope, version, d, kind, at), kind === "publish" ? "Design published." :
      kind === "schedule" ? "Publishing scheduled." : "Draft saved.", () => {
        if (kind === "publish") { setVersion(version + 1); setDirty(false); }
      });
  };
  const authHtml = exportAuthEmail(auth, state.designs.global ?? DEFAULT_EMAIL_DESIGN, "https://myavspace.app");
  const scopeLabel = (k: string) => k === "global" ? "Global default" : types.find(t => t.key === k)?.label ?? k;
  return <>
    <div className="row" role="tablist" aria-label="Email Studio sections" style={{ gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
      {([["brand","Brand Kit"],["builder","Template Builder"],["publish","Preview & Publish"]] as [Tab,string][]).map(([k,l]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={"btn " + (tab === k ? "pri" : "")} onClick={() => {
          if (k === "brand" && scope !== "global" && !switchScope("global")) return; setTab(k);
        }}>{l}</button>)}
    </div>
    {notice && <p role="status" className="flash">{notice}</p>}
    {tab === "brand" && <section className="box sec form">
      <h2 className="full">Global brand kit</h2>
      <p className="small mut full">Changes become active when you publish. Individual templates can override the global design.</p>
      <div className="row full" style={{ gap: 8, flexWrap: "wrap" }}>{palettes.map(p => <button type="button" className="btn" key={p.label}
        onClick={() => { setD({ ...d, ...p.design, blocks: d.blocks }); setDirty(true); }}>{p.label}</button>)}</div>
      {COLORS.map(([k,l]) => <label key={k} className="f">{l}<input type="color" value={String(d[k])} onChange={e => change(k,e.target.value)} /></label>)}
      <label className="f">Font<select value={d.font} onChange={e => change("font",e.target.value as EmailDesign["font"])}>
        <option value="sans">Sans serif</option><option value="serif">Serif</option></select></label>
      <label className="f">Alignment<select value={d.align} onChange={e => change("align",e.target.value as EmailDesign["align"])}>
        <option value="left">Left</option><option value="center">Center</option></select></label>
      {([["width","Width",480,720],["radius","Corner radius",0,24],["logoSize","Logo height",16,80]] as const).map(([k,l,min,max]) =>
        <label key={k} className="f">{l} (px)<input type="number" min={min} max={max} value={d[k]} onChange={e => change(k,Number(e.target.value))} /></label>)}
      <label className="f row"><input type="checkbox" checked={d.showName} onChange={e => change("showName",e.target.checked)} style={{ width: "auto" }} /> Show platform name</label>
      <label className="f full">Logo URL<input type="url" value={d.logoUrl} placeholder="Platform logo by default" onChange={e => change("logoUrl",e.target.value)} /></label>
      <label className="f full">Banner URL<input type="url" value={d.bannerUrl} onChange={e => change("bannerUrl",e.target.value)} /></label>
      <label className="f full">Banner description<input maxLength={200} value={d.bannerAlt} onChange={e => change("bannerAlt",e.target.value)} /></label>
      <label className="f full">Footer note<textarea maxLength={1000} value={d.footerNote} onChange={e => change("footerNote",e.target.value)} /></label>
    </section>}
    {tab === "builder" && <section className="box sec">
      <h2>Template Builder</h2>
      <label className="f">Email template<select value={scope} onChange={e => switchScope(e.target.value)}>
        <option value="global">Global default</option>{types.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
      <p className="small mut">Editing version {version}. {scope === "global" ? "Applies to templates without an override." : "This design overrides the global default when published."}</p>
      {scope !== "global" && <Link className="btn sm" href={"/admin/email#t-" + scope}>Edit subject and message</Link>}
      <h3>Layout library</h3>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{Object.entries(STUDIO_LAYOUTS).map(([k,p]) =>
        <button key={k} className="btn" onClick={() => { if (window.confirm("Replace the current block layout?")) change("blocks",p.blocks.map(b => ({ ...b }))); }}>{p.label}</button>)}</div>
      <p className="small mut">Drag blocks to reorder, or use the arrow buttons. The message and primary action stay in every layout.</p>
      {d.blocks.map((b,i) => <div key={b.id} className="box sec" draggable onDragStart={() => setDrag(b.id)}
        onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (drag) move(drag,i); setDrag(null); }}>
        <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{i + 1}. {LABELS[b.type]}</b>
          <button className="btn sm" aria-label="Move up" disabled={i === 0} onClick={() => move(b.id,i-1)}>↑</button>
          <button className="btn sm" aria-label="Move down" disabled={i === d.blocks.length-1} onClick={() => move(b.id,i+1)}>↓</button>
          {!["message","action"].includes(b.type) && <button className="btn sm" onClick={() => { if (target === b.id) setTarget("banner"); change("blocks",d.blocks.filter(x => x.id !== b.id)); }}>Remove</button>}
        </div>
        {["heading","card"].includes(b.type) && <label className="f">Heading<input maxLength={160} value={b.title} onChange={e => updateBlock(b.id,{title:e.target.value})} /></label>}
        {["text","card"].includes(b.type) && <label className="f">Text<textarea maxLength={1200} value={b.text} onChange={e => updateBlock(b.id,{text:e.target.value})} /></label>}
        {["image","button"].includes(b.type) && <label className="f">URL<input value={b.url} maxLength={1500} placeholder={b.type === "image" ? "https://..." : "/notifications"}
          onChange={e => updateBlock(b.id,{url:e.target.value})} /></label>}
        {b.type === "image" && <label className="f">Image description<input maxLength={200} value={b.alt} onChange={e => updateBlock(b.id,{alt:e.target.value})} /></label>}
        {b.type === "button" && <label className="f">Button label<input maxLength={40} value={b.label} onChange={e => updateBlock(b.id,{label:e.target.value})} /></label>}
      </div>)}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{BLOCK_TYPES.filter(t => t !== "message" && t !== "action").map(t =>
        <button key={t} className="btn sm" disabled={d.blocks.length >= 12} onClick={() => add(t)}>+ {LABELS[t]}</button>)}</div>
      <label className="f">Inbox preview text<input maxLength={150} value={d.preheader} placeholder="Uses the subject by default" onChange={e => change("preheader",e.target.value)} /></label>
    </section>}
    {(tab === "brand" || tab === "builder") && <section className="box sec">
      <h2>Image library</h2>
      <label className="f">Place image in<select value={target} onChange={e => setTarget(e.target.value)}>
        <option value="logo">Header logo</option><option value="banner">Banner</option>
        {d.blocks.filter(b => b.type === "image").map(b => <option value={b.id} key={b.id}>Image block {d.blocks.indexOf(b)+1}</option>)}
      </select></label>
      <label className="f">Upload PNG, JPEG or WebP up to 512 KB<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]; if (!file) return;
        const f = new FormData(); f.set("image",file);
        run(() => uploadStudioAsset(f), "Image uploaded and selected.", r => { if (r.url) applyAsset(r.url); });
        e.target.value = "";
      }} /></label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{state.assets.map(a => <button key={a.id} className="btn" onClick={() => applyAsset(assetUrl(a.id))}
        title={a.name} style={{ maxWidth: 140 }}><img src={assetUrl(a.id)} alt="" style={{ width: 90, height: 55, objectFit: "contain", display: "block" }} />{a.name.slice(0,18)}</button>)}</div>
      <p className="small mut">Uploaded images are public so email clients can display them. Add a description to image blocks.</p>
    </section>}
    <section className="box sec">
      <h2>Live preview</h2>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {(["desktop","mobile"] as const).map(v => <button key={v} className="btn sm" aria-pressed={device===v} onClick={() => setDevice(v)}>{v}</button>)}
        {(["light","dark"] as const).map(v => <button key={v} className="btn sm" aria-pressed={mode===v} onClick={() => setMode(v)}>{v} inbox</button>)}
      </div>
      <div style={{ margin: "12px 0", padding: 12, border: "1px solid #aaa", borderRadius: 6 }}>
        <b>{platform}</b> · {d.preheader || selected?.subject || "Email subject"}
      </div>
      <iframe title="Email preview" sandbox="" srcDoc={preview.html} style={{ width: "100%", maxWidth: device === "mobile" ? 375 : 760,
        height: 520, border: "1px solid #aaa", filter: mode === "dark" ? "invert(1) hue-rotate(180deg)" : undefined }} />
      <p className="small mut">Dark inbox is a simulation. Email apps may render colors and images differently.</p>
    </section>
    {issues.length > 0 && <p className="flash err" role="alert">{issues.join(" ")}</p>}
    <section className="box sec">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="btn" disabled={busy || !!issues.length} onClick={() => save("draft")}>Save draft</button>
        <button className="btn" disabled={busy || !!issues.length} onClick={() => {
          if (window.confirm("Send this preview to your own account email?")) run(() => testStudio(scope,d),"Test queued to your account email.");
        }}>Send test to me</button>
        <button className="btn pri" disabled={busy || !!issues.length} onClick={() => { setTab("publish"); }}>Preview & Publish</button>
      </div>
    </section>
    {tab === "publish" && <>
      <section className="box sec"><h2>Publish design</h2>
        <p className="small mut">{scopeLabel(scope)} · based on version {version}. Publishing changes future emails.</p>
        <button className="btn pri" disabled={busy || !!issues.length} onClick={() => save("publish")}>Publish now</button>
        <label className="f">Schedule in your local time<input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></label>
        <button className="btn" disabled={busy || !!issues.length || !when} onClick={() => save("schedule")}>Schedule publishing</button>
        <p className="small mut">Scheduled designs activate on the next minute after the selected time. A newer published version prevents an older schedule from overwriting it.</p>
      </section>
      <section className="box sec"><h2>Drafts and schedules</h2>
        {state.drafts.filter(x => x.status === "draft" || x.status === "scheduled" || x.status === "conflict").map(x =>
          <div key={x.id} className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <span>{scopeLabel(x.scope)} · {x.status} · {x.publish_at ? time(x.publish_at) : time(x.created_at)}</span>
            <button className="btn sm" onClick={() => load(x.design,x.expected_version,x.scope)}>Load</button>
            {x.status !== "conflict" && <button className="btn sm" disabled={busy} onClick={() => run(() => changeStudioDraft(x.id,"cancel"),"Draft or schedule cancelled.")}>Cancel</button>}
            {x.status === "draft" && <button className="btn sm" disabled={busy} onClick={() => {
              if (window.confirm("Publish this saved draft?")) run(() => changeStudioDraft(x.id,"publish"),"Draft published.");
            }}>Publish draft</button>}
          </div>)}
        {!state.drafts.some(x => ["draft","scheduled","conflict"].includes(x.status)) && <p className="small mut">No pending drafts or schedules.</p>}
      </section>
      <section className="box sec"><h2>Version history</h2>
        {state.history.filter(x => x.scope === scope).map(x => <div key={x.version} className="row" style={{ gap: 8, marginBottom: 8 }}>
          <span>Version {x.version} · {time(x.saved_at)}</span><button className="btn sm" onClick={() => load(x.design, state.versions[scope] ?? 0, scope)}>Restore to editor</button>
        </div>)}
        {!state.history.some(x => x.scope === scope) && <p className="small mut">No published versions yet.</p>}
      </section>
      <section className="box sec"><h2>Supabase Auth emails</h2>
        <p className="small mut">Export the saved global design. Publish it separately in Supabase Authentication → Email Templates. Security links and codes stay protected.</p>
        <label className="f">Security email<select value={auth} onChange={e => { setAuth(e.target.value as AuthEmailKey); setCopied(false); }}>
          {Object.keys(AUTH_EMAILS).map(k => <option key={k} value={k}>{AUTH_EMAILS[k as AuthEmailKey][0]}</option>)}</select></label>
        <iframe title="Auth email preview" sandbox="" srcDoc={authHtml.replaceAll("{{ .ConfirmationURL }}",appUrl + "/auth/preview")
          .replaceAll("{{ .Email }}","alex@example.com").replaceAll("{{ .NewEmail }}","new@example.com").replaceAll("{{ .Token }}","123456")}
          style={{ width: "100%", height: 380, border: "1px solid #aaa" }} />
        <textarea readOnly value={authHtml} rows={5} aria-label="Auth HTML" style={{ width: "100%" }} />
        <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(authHtml); setCopied(true); } catch { setNotice("Select and copy the HTML above."); } }}>{copied ? "Copied" : "Copy HTML"}</button>
      </section>
    </>}
    {dirty && <p className="small mut">Unsaved changes in the editor.</p>}
  </>;
}
