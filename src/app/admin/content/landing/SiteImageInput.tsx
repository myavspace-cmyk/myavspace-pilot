"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

// Upload a landing-page picture to the public site-images library (content admins only). JPG, PNG, WebP or AVIF, 10 MB.
// WebP or AVIF at about 2000 px wide (hero) or 900 px (cards) keeps the page fast.
export default function SiteImageInput({ name, label, defaultValue, folder }: { name: string; label: string; defaultValue?: string; folder: string }) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setErr("");
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) { setErr("Use JPG, PNG, WebP or AVIF."); return; }
    if (file.size > 10 * 1024 * 1024) { setErr("10 MB maximum."); return; }
    setBusy(true);
    const ext = file.type.split("/")[1].replace("jpeg", "jpg");
    const path = `${folder}/${crypto.randomUUID()}.${ext}`;
    const sb = browserClient();
    const { error } = await sb.storage.from("site-images").upload(path, file, { contentType: file.type, upsert: false });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setUrl(sb.storage.from("site-images").getPublicUrl(path).data.publicUrl);
  }
  return (
    <div className="f creative">
      <span>{label}</span>
      <input type="hidden" name={name} value={url} />
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={upload} aria-label={`Upload ${label}`} />
        {url && <button type="button" className="btn sm" onClick={() => setUrl("")}>Remove picture</button>}
      </div>
      {busy && <span className="small mut">Uploading…</span>}{err && <span className="small" style={{ color: "var(--redd)" }} role="alert">{err}</span>}
      {url ? <img src={url} alt="" className="creative-prev" /> : <span className="small mut">No picture: the lit-stage design shows instead.</span>}
    </div>
  );
}
