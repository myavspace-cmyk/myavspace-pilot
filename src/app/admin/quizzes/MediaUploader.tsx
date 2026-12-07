"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

// Uploads study files straight from the browser to storage (up to 50 MB), then records them with the server action.
// Links (YouTube, Vimeo, a web page) skip the upload.
type Section = { id: string; title: string };
const KIND_OF = (t: string) => t.startsWith("image/") ? "image" : t === "application/pdf" ? "pdf" : t.startsWith("video/") ? "video" : null;

export default function MediaUploader({ position, sections, addMedia }: { position: string; sections: Section[]; addMedia: (f: FormData) => Promise<void> }) {
  const [mode, setMode] = useState<"file" | "link">("file");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.set("position", position);
    if (mode === "file") {
      const file = fd.get("file");
      if (!(file instanceof File) || file.size === 0) { setErr("Choose a file."); return; }
      const kind = KIND_OF(file.type);
      if (!kind) { setErr("Upload an image (JPG, PNG, WebP, GIF), a PDF, or a video (MP4, WebM, MOV)."); return; }
      if (file.size > 50 * 1024 * 1024) { setErr("Files must be 50 MB or smaller. For longer videos, add a YouTube or Vimeo link."); return; }
      setBusy(`Uploading ${(file.size / 1048576).toFixed(1)} MB…`);
      const ext = (file.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
      const path = `study/${position}/${crypto.randomUUID()}.${ext}`;
      const { error } = await browserClient().storage.from("quiz-media").upload(path, file, { contentType: file.type, upsert: false });
      if (error) { setBusy(""); setErr(error.message); return; }
      fd.delete("file");
      fd.set("kind", kind); fd.set("path", path);
      if (!String(fd.get("title") ?? "").trim()) fd.set("title", file.name.replace(/\.[^.]+$/, ""));
    } else {
      const url = String(fd.get("url") ?? "").trim();
      if (!/^https?:\/\//i.test(url)) { setErr("Links must start with http:// or https://"); return; }
      fd.set("kind", /youtube\.com|youtu\.be|vimeo\.com/i.test(url) ? "video_link" : "link");
    }
    setBusy("Saving…");
    await addMedia(fd);
  }

  return (
    <form onSubmit={submit} className="form" data-testid="media-uploader">
      <div className="f full row" style={{ gap: 14 }}>
        <label className="row small" style={{ gap: 6, fontWeight: 500 }}><input type="radio" name="mode" checked={mode === "file"} onChange={() => setMode("file")} style={{ width: "auto" }} />Upload a file</label>
        <label className="row small" style={{ gap: 6, fontWeight: 500 }}><input type="radio" name="mode" checked={mode === "link"} onChange={() => setMode("link")} style={{ width: "auto" }} />Add a link (YouTube, Vimeo, web page)</label>
      </div>
      {mode === "file"
        ? <label className="f full">File<input name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4,video/webm,video/quicktime" required /></label>
        : <label className="f full">Link<input name="url" type="url" placeholder="https://www.youtube.com/watch?v=…" required /></label>}
      <label className="f">Title<input name="title" maxLength={160} placeholder="What it shows" /></label>
      <label className="f">Show under section<select name="section" defaultValue=""><option value="">Top of the guide</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      <div className="row full" style={{ gap: 10 }}>
        <button className="btn sm pri" disabled={!!busy}>{busy || "Add material"}</button>
        {err && <span className="small" style={{ color: "var(--redd)" }} role="alert">{err}</span>}
        <span className="small mut">Images, PDFs and videos up to 50 MB.</span>
      </div>
    </form>
  );
}
