"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

// Upload a banner, logo or video straight to storage (public ad-creatives bucket), or paste an https link.
// The resulting address goes into a normal form field, so the campaign form saves it with everything else.
export default function CreativeInput({ name, label, kind, defaultValue }: { name: string; label: string; kind: "image" | "video"; defaultValue?: string | null }) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setErr("");
    const ok = kind === "image" ? /^image\/(jpeg|png|webp|gif)$/.test(file.type) : /^video\/(mp4|webm)$/.test(file.type);
    if (!ok) { setErr(kind === "image" ? "Use JPG, PNG, WebP or GIF." : "Use MP4 or WebM."); return; }
    if (file.size > 50 * 1024 * 1024) { setErr("50 MB maximum."); return; }
    setBusy("Uploading…");
    const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
    const path = `creatives/${crypto.randomUUID()}.${ext}`;
    const sb = browserClient();
    const { error } = await sb.storage.from("ad-creatives").upload(path, file, { contentType: file.type, upsert: false });
    setBusy("");
    if (error) { setErr(error.message); return; }
    setUrl(sb.storage.from("ad-creatives").getPublicUrl(path).data.publicUrl);
  }
  return (
    <div className="f creative">
      <span>{label}</span>
      <input name={name} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or upload" pattern="https://.*" />
      <input type="file" accept={kind === "image" ? "image/jpeg,image/png,image/webp,image/gif" : "video/mp4,video/webm"} onChange={upload} aria-label={`Upload ${label}`} />
      {busy && <span className="small mut">{busy}</span>}{err && <span className="small" style={{ color: "var(--redd)" }} role="alert">{err}</span>}
      {url && (kind === "image" ? <img src={url} alt="" className="creative-prev" /> : <video src={url} className="creative-prev" muted controls />)}
    </div>
  );
}
