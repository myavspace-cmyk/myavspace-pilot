"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { qrSvg } from "@/lib/qr";
import Ico from "./icons";
import { setMedia } from "./actions";

// Tabs that switch on the client; the URL keeps ?tab= so links and reloads land on the same tab.
export function ProTabs({ tabs, initial, panels }: { tabs: [string, string, string][]; initial: string; panels: Record<string, React.ReactNode> }) {
  const [tab, setTab] = useState(tabs.some((t) => t[0] === initial) ? initial : tabs[0][0]);
  const go = (k: string) => {
    setTab(k);
    const u = new URL(window.location.href); u.searchParams.set("tab", k); u.searchParams.delete("msg"); u.searchParams.delete("err"); u.hash = "";
    window.history.replaceState(null, "", u.toString());
  };
  useEffect(() => {
    const on = (e: Event) => { const k = (e as CustomEvent<string>).detail; if (k) go(k); };
    window.addEventListener("pro-tab", on); return () => window.removeEventListener("pro-tab", on);
  });
  return <>
    <nav className="pro-tabs" role="tablist" aria-label="Profile sections">
      {tabs.map(([k, label, icon]) => (
        <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} className={tab === k ? "on" : ""} onClick={() => go(k)} data-testid={`tab-${k}`}>
          <Ico n={icon} size={17} />{label}</button>
      ))}
    </nav>
    {tabs.map(([k]) => <section key={k} id={`panel-${k}`} role="tabpanel" aria-labelledby={`tab-${k}`} hidden={tab !== k} className="pro-panel">{panels[k]}</section>)}
  </>;
}

// Link-like button that switches tab without reloading.
export function TabLink({ tab, children, className }: { tab: string; children: React.ReactNode; className?: string }) {
  return <button type="button" className={className ?? "pro-link"} onClick={() => window.dispatchEvent(new CustomEvent("pro-tab", { detail: tab }))}>{children}</button>;
}

// Pencil (or button) that opens a dialog with an edit form. Opens by itself when the URL hash names it.
export function Editor({ id, title, label, button, children, wide }: { id: string; title: string; label?: string; button?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const check = () => { if (window.location.hash === `#${id}`) ref.current?.showModal(); };
    check(); window.addEventListener("hashchange", check); return () => window.removeEventListener("hashchange", check);
  }, [id]);
  const close = () => { ref.current?.close(); if (window.location.hash === `#${id}`) window.history.replaceState(null, "", window.location.pathname + window.location.search); };
  return <>
    {button ? <button type="button" className="pro-btn-wrap" onClick={() => ref.current?.showModal()} data-testid={`open-${id}`}>{button}</button>
      : <button type="button" className="pro-pencil" onClick={() => ref.current?.showModal()} aria-label={label ?? `Edit ${title}`} title={label ?? `Edit ${title}`} data-testid={`open-${id}`}><Ico n="pencil" size={16} /></button>}
    <dialog ref={ref} className={`pro-dlg${wide ? " wide" : ""}`} aria-label={title} onClose={close}>
      <div className="pro-dlg-h"><h3>{title}</h3><button type="button" className="pro-x" onClick={close} aria-label="Close"><Ico n="x" /></button></div>
      <div className="pro-dlg-b" onSubmit={() => setTimeout(close, 60)}>{children}</div>
    </dialog>
  </>;
}

const IMG = /^image\/(jpeg|png|webp)$/;
async function upload(file: File, folder: string) {
  const sb = browserClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error("Sign in again to upload.");
  const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const path = `${user.id}/${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("profile-media").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

// Profile picture or cover photo: upload, replace, remove, and reposition (object-position).
export function PictureEditor({ kind, url, pos, fallback }: { kind: "avatar" | "cover"; url: string | null; pos: string; fallback: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [x, setX] = useState(Number(pos.split(" ")[0].replace("%", "")) || 50);
  const [y, setY] = useState(Number(pos.split(" ")[1]?.replace("%", "")) || 50);
  const shown = url ?? fallback;
  const run = async (fn: () => Promise<string | null>) => { setBusy(true); setErr(""); try { const e = await fn(); if (e) setErr(e); else router.refresh(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (!IMG.test(f.type)) { setErr("Use a JPG, PNG or WebP picture."); return; }
    if (f.size > 10 * 1024 * 1024) { setErr("10 MB maximum."); return; }
    run(async () => { const path = await upload(f, kind); setX(50); setY(50); return setMedia(kind, path, "50% 50%"); });
  };
  return (
    <div className="pro-pic-ed" data-testid={`${kind}-editor`}>
      <div className={`pro-pic-prev ${kind}`}><img src={shown} alt="" style={{ objectPosition: `${x}% ${y}%` }} /></div>
      <label className="pro-btn"><Ico n="camera" size={16} />{url ? "Replace picture" : "Upload picture"}
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} hidden data-testid={`${kind}-file`} /></label>
      <fieldset className="pro-pos" disabled={!url || busy}><legend className="small mut">Reposition</legend>
        <label className="small">Left ↔ right<input type="range" min={0} max={100} value={x} onChange={(e) => setX(+e.target.value)} /></label>
        <label className="small">Top ↕ bottom<input type="range" min={0} max={100} value={y} onChange={(e) => setY(+e.target.value)} /></label>
        <button type="button" className="pro-btn sm" onClick={() => run(() => setMedia(kind, null, `${x}% ${y}%`))}>Save position</button>
      </fieldset>
      {url && <button type="button" className="pro-btn sm ghost" disabled={busy} onClick={() => run(() => setMedia(kind, null, null))}>
        {kind === "cover" ? "Use the default cover" : "Remove picture"}</button>}
      {busy && <p className="small mut" role="status">Saving…</p>}{err && <p className="small pro-err" role="alert">{err}</p>}
      <p className="small mut">{kind === "cover" ? "Wide pictures work best, about 1600 × 500." : "A clear, square head-and-shoulders photo works best."} JPG, PNG or WebP, 10 MB max.</p>
    </div>
  );
}

// Résumé PDF.
export function ResumeEditor({ name, url }: { name: string | null; url: string | null }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (f.type !== "application/pdf") { setErr("Upload your résumé as a PDF."); return; }
    if (f.size > 10 * 1024 * 1024) { setErr("10 MB maximum."); return; }
    setBusy(true); setErr("");
    try { const path = await upload(f, "resume"); const e2 = await setMedia("resume", path, null, f.name.slice(0, 120)); if (e2) setErr(e2); else router.refresh(); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  const remove = async () => { setBusy(true); const e2 = await setMedia("resume", null, null); if (e2) setErr(e2); else router.refresh(); setBusy(false); };
  return <div className="pro-row wrap">
    {url ? <a href={url} target="_blank" rel="noopener" className="pro-btn sm"><Ico n="file" size={16} />{name ?? "Résumé.pdf"}</a> : <span className="small mut">No résumé yet.</span>}
    <label className="pro-btn sm"><Ico n="download" size={16} />{url ? "Replace PDF" : "Upload PDF"}<input type="file" accept="application/pdf" hidden onChange={pick} data-testid="resume-file" /></label>
    {url && <button type="button" className="pro-btn sm ghost" onClick={remove} disabled={busy}>Remove</button>}
    {busy && <span className="small mut" role="status">Saving…</span>}{err && <span className="small pro-err" role="alert">{err}</span>}
  </div>;
}

// Photo or video for a portfolio project; the path is submitted with the form.
export function MediaField({ path, kind, url, allowVideo }: { path: string | null; kind: string | null; url: string | null; allowVideo: boolean }) {
  const [p, setP] = useState(path ?? ""); const [k, setK] = useState(kind ?? ""); const [u, setU] = useState(url ?? "");
  const [changed, setChanged] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setErr("");
    const isVid = /^video\/(mp4|webm|quicktime)$/.test(f.type);
    if (!IMG.test(f.type) && !isVid) { setErr("Use a JPG, PNG or WebP photo, or an MP4, WebM or MOV video."); return; }
    if (isVid && !allowVideo) { setErr("Video uploads are part of the paid plans. Add a video link instead."); return; }
    if (f.size > (isVid ? 50 : 10) * 1024 * 1024) { setErr(isVid ? "Videos: 50 MB maximum." : "Photos: 10 MB maximum."); return; }
    setBusy(true);
    try { const np = await upload(f, "portfolio"); setP(np); setK(isVid ? "video" : "image"); setU(URL.createObjectURL(f)); setChanged(true); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  return <div className="f full">
    <span>Photo or video</span>
    <input type="hidden" name="media_path" value={p} /><input type="hidden" name="media_kind" value={k} /><input type="hidden" name="media_changed" value={changed ? "1" : "0"} />
    {u && (k === "video" ? <video src={u} className="pro-media-prev" controls muted /> : <img src={u} alt="" className="pro-media-prev" />)}
    <div className="pro-row wrap">
      <label className="pro-btn sm"><Ico n="camera" size={16} />{u ? "Replace" : "Upload"}<input type="file" hidden accept={`image/jpeg,image/png,image/webp${allowVideo ? ",video/mp4,video/webm,video/quicktime" : ""}`} onChange={pick} data-testid="portfolio-file" /></label>
      {u && <button type="button" className="pro-btn sm ghost" onClick={() => { setP(""); setK(""); setU(""); setChanged(true); }}>Remove</button>}
      {busy && <span className="small mut" role="status">Uploading…</span>}
    </div>
    {err && <span className="small pro-err" role="alert">{err}</span>}
    <span className="small mut">Photos up to 10 MB{allowVideo ? "; videos (MP4, WebM, MOV) up to 50 MB" : ""}. Only upload work you have permission to show.</span>
  </div>;
}

// Copy link, share sheet, QR code, PDF and previews.
export function ShareTools({ url, slug, name, locked }: { url: string; slug: string; name: string; locked?: boolean }) {
  const [copied, setCopied] = useState(false); const [qr, setQr] = useState(false);
  const svg = qr ? qrSvg(url, 220) : "";
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("Copy your profile link", url); } };
  const share = async () => { if (navigator.share) { try { await navigator.share({ title: `${name} · MyAVSpace`, url }); } catch { /* closed */ } } else copy(); };
  const dl = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([qrSvg(url, 1024)], { type: "image/svg+xml" })); a.download = `${slug}-qr.svg`; a.click(); };
  if (locked) return <p className="small mut">Sharing tools are part of the paid plans.</p>;
  return <div className="pro-share" data-testid="share-tools">
    <div className="pro-linkbox"><Ico n="link" size={16} /><code data-testid="share-url">{url}</code></div>
    <div className="pro-row wrap">
      <button type="button" className="pro-btn sm" onClick={copy} data-testid="copy-link"><Ico n="link" size={16} />{copied ? "Copied" : "Copy profile link"}</button>
      <button type="button" className="pro-btn sm" onClick={share}><Ico n="share" size={16} />Share profile</button>
      <button type="button" className="pro-btn sm" onClick={() => setQr(!qr)} aria-expanded={qr} data-testid="qr-toggle"><Ico n="qr" size={16} />QR code</button>
      <a className="pro-btn sm" href={`/pro/${slug}/print`} target="_blank" rel="noopener"><Ico n="download" size={16} />Download PDF</a>
      <a className="pro-btn sm" href={`/pro/${slug}?as=member`} target="_blank" rel="noopener"><Ico n="eye" size={16} />Preview as a member</a>
      <a className="pro-btn sm" href={`/pro/${slug}?as=public`} target="_blank" rel="noopener"><Ico n="eye" size={16} />Preview as a visitor</a>
    </div>
    {qr && <div className="pro-qr"><div dangerouslySetInnerHTML={{ __html: svg }} data-testid="qr-code" /><button type="button" className="pro-btn sm" onClick={dl}>Download QR code</button></div>}
  </div>;
}
