"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { markRead, postMessage, setGroupPhoto } from "./actions";

// Redraws the picture as a JPEG (1600 px at most) before it leaves the phone. This also drops the location and camera
// details that phones store inside photos.
async function toJpeg(file: File): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext("2d"); if (!x) throw new Error("This browser can't prepare photos.");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That photo couldn't be read."))), "image/jpeg", 0.85));
}
async function upload(file: File, group: string): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Pick a photo.");
  const blob = await toJpeg(file).catch(() => { throw new Error("That photo couldn't be read. Try a JPG or PNG."); });
  const sb = browserClient(); const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error("Sign in again to add a photo.");
  const path = `${group}/${user.id}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from("group-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("The photo couldn't be uploaded. Try again.");
  return path;
}

export function Composer({ group, photos, max }: { group: string; photos: boolean; max: number }) {
  const router = useRouter(); const [body, setBody] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy || (!body.trim() && !file)) return;
    setBusy(true); setErr("");
    try {
      const bad = await postMessage(group, body, file ? await upload(file, group) : null);
      if (bad) setErr(bad); else { setBody(""); setFile(null); router.refresh(); }
    } catch (x) { setErr((x as Error).message || "That didn't send. Try again."); }
    setBusy(false);
  };
  return <form onSubmit={send} className="grp-send" data-testid="group-composer">
    {err && <p className="flash err" role="alert">{err}</p>}
    {file && <p className="small mut">Photo: {file.name} <button type="button" className="btn sm" onClick={() => setFile(null)}>Remove</button></p>}
    <div className="grp-send-row">
      {photos && <label className="btn sm">Photo<input type="file" accept="image/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} /></label>}
      <textarea aria-label="Message" rows={2} maxLength={max} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message" />
      <button className="btn pri" disabled={busy || (!body.trim() && !file)}>{busy ? "Sending" : "Send"}</button>
    </div></form>;
}

// Scrolls to the newest message, marks the group read, and checks for new messages every 10 seconds while it's on screen.
export function Live({ group, last }: { group: string; last: number }) {
  const router = useRouter(); const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); if (last) markRead(group).catch(() => undefined); }, [group, last]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector(".grp-msg details[open]")) router.refresh(); }, 10000);
    return () => clearInterval(t);
  }, [router]);
  return <div ref={end} />;
}

export function ShareLink({ url, title }: { url: string; title: string }) {
  const [done, setDone] = useState("");
  const copy = async () => { try { await navigator.clipboard.writeText(url); setDone("Copied"); } catch { setDone("Press and hold the link to copy it"); } };
  const share = async () => { if (!navigator.share) return copy(); try { await navigator.share({ title: `Join ${title} on MyAVSpace`, url }); } catch { /* closed */ } };
  return <div className="full"><input readOnly value={url} aria-label="Group link" onFocus={(e) => e.target.select()} data-testid="group-link" />
    <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm pri" onClick={share}>Share link</button><button type="button" className="btn sm" onClick={copy}>Copy</button>
      <span className="small mut" role="status">{done}</span></div></div>;
}

export function GroupPhoto({ group, has }: { group: string; has: boolean }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const run = async (file: File | null) => { setBusy(true); setErr("");
    try { const bad = await setGroupPhoto(group, file ? await upload(file, group) : null); if (bad) setErr(bad); else router.refresh(); } catch (x) { setErr((x as Error).message); }
    setBusy(false); };
  return <div><div className="row"><label className="btn sm">{busy ? "Saving" : has ? "Replace photo" : "Add group photo"}
    <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(f); }} /></label>
    {has && <button type="button" className="btn sm" disabled={busy} onClick={() => run(null)}>Remove photo</button>}</div>
    {err && <p className="flash err" role="alert">{err}</p>}</div>;
}
