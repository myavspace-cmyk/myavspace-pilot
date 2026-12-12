"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { planFileError } from "@/lib/floor-plans";
import { discardPlan, publishPlan, reservePlan, verifyPlan } from "./plan-actions";

// Reserve -> upload straight to storage (the reserved path only; no overwrite) -> verify -> publish.
export default function PlanUpload({ eventId, roomId, roomName }: { eventId: string; roomId: string; roomName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget); const file = fd.get("file") as File | null; const title = String(fd.get("title") ?? "");
    const bad = planFileError(file && file.size ? file : null, title); if (bad) { setMsg({ ok: false, text: bad }); return; }
    setBusy(true); setMsg({ ok: true, text: "Uploading…" });
    const r = await reservePlan(eventId, roomId, title, file!.type, file!.size);
    if (!r.ok) { setBusy(false); setMsg({ ok: false, text: r.error }); return; }
    const up = await browserClient().storage.from("room-plans").upload(r.path, file!, { upsert: false, contentType: file!.type });
    if (up.error) { await discardPlan(r.plan); setBusy(false); setMsg({ ok: false, text: "The upload didn't finish. Try again." }); return; }
    setMsg({ ok: true, text: "Checking the file…" });
    const v = await verifyPlan(r.plan);
    if (!v.ok) { await discardPlan(r.plan); setBusy(false); setMsg({ ok: false, text: v.error }); return; }
    const p = await publishPlan(eventId, r.plan);
    setBusy(false);
    if (!p.ok) { setMsg({ ok: false, text: p.error }); return; }
    setMsg({ ok: true, text: `Published version ${p.version}. Crew in ${roomName} were notified.` });
    (e.target as HTMLFormElement).reset(); router.refresh();
  }
  return (
    <details className="ros-edit"><summary className="btn sm">Upload a plan for {roomName}</summary>
      <form onSubmit={submit} className="inl" data-testid="fp-upload" style={{ marginTop: 8 }}>
        <label className="f">Name<input name="title" required maxLength={120} placeholder="e.g. Ballroom A, final" /></label>
        <label className="f">File (PDF, PNG, JPEG or WebP, up to 25 MB)<input type="file" name="file" required accept="application/pdf,image/png,image/jpeg,image/webp" /></label>
        <button className="btn sm pri" disabled={busy}>{busy ? "Working…" : "Upload and publish"}</button>
        {msg && <div className={msg.ok ? "small" : "flash err"} role={msg.ok ? "status" : "alert"}>{msg.text}</div>}
      </form>
    </details>
  );
}
