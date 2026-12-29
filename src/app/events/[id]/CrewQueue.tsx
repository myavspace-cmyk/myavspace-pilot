"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { enqueue, queued, dismiss, startQueue, shrinkPhoto, QUEUE_EVENT, type QueueItem } from "@/lib/offline-queue";

// Crew actions on phones for job costing (shown only when the job_costing switch is on).
// Everything goes through the offline queue: with no signal it waits on the phone and sends itself later.

const newKey = () => crypto.randomUUID();

// Photo goes straight to private storage under <event>/<me>/<key>.jpg (storage rules check the path).
const uploadPhoto = async (item: QueueItem): Promise<string | null> => {
  if (!item.photo) return null;
  const sb = browserClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const path = `${item.body.event}/${user.id}/${item.key}.jpg`;
  const { error } = await sb.storage.from("job-addons").upload(path, item.photo, { contentType: "image/jpeg", upsert: false });
  return !error || /exists|duplicate/i.test(error.message) ? path : null;
};

function useQueue() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const router = useRouter();
  useEffect(() => {
    startQueue(uploadPhoto);
    let before = -1;
    const load = () => queued().then((q) => {
      setItems(q);
      if (before > q.length) router.refresh(); // something was sent: show the new times
      before = q.length;
    });
    load();
    window.addEventListener(QUEUE_EVENT, load);
    return () => window.removeEventListener(QUEUE_EVENT, load);
  }, [router]);
  return items;
}

/** "Waiting to send" list: what's on this phone and not yet recorded, and anything that was refused. */
export function QueueList() {
  const items = useQueue();
  if (!items.length) return null;
  return (
    <div className="box flat jc-queue" role="status" data-testid="queue-list">
      <b>{items.length === 1 ? "1 item" : `${items.length} items`} waiting to send</b>
      <ul className="small">{items.map((i) => {
        const refusedMsg = i.lastError?.startsWith("!") ? i.lastError.slice(1) : null;
        return <li key={i.key}>
          {i.label} · {new Date(i.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          {refusedMsg ? <> · <span className="err">Not recorded: {refusedMsg}</span> <button className="btn sm ghost" onClick={() => void dismiss(i.key)}>Dismiss</button></>
            : <span className="mut"> · {i.lastError ?? "sending…"}</span>}
        </li>;
      })}</ul>
    </div>
  );
}

/** Check in / check out button for the show lead; records the tap time even without signal. */
export function QueuedCheck({ offer, act, name }: { offer: string; act: "in" | "out"; name: string }) {
  const items = useQueue();
  const waiting = items.some((i) => i.url === "/api/job/attendance" && i.body.offer === offer && i.body.action === act);
  return (
    <button type="button" className={act === "in" ? "btn ok sm" : "btn sm"} disabled={waiting} data-testid={act === "in" ? "check-in" : "check-out"}
      onClick={() => void enqueue({ key: newKey(), url: "/api/job/attendance", body: { offer, action: act }, at: new Date().toISOString(),
        label: `${act === "in" ? "Check in" : "Check out"} ${name}` })}>
      {waiting ? "Saved, sending…" : act === "in" ? "Check in" : "Check out"}
    </button>
  );
}

/** Log a show-site add-on (extra gear or labor the client asked for). The office sets the price when approving. */
export function AddOnForm({ event }: { event: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <section className="box" id="addons" data-testid="addon-box">
      <div className="bh"><h2>Show-site add-ons</h2>
        {!open && <button className="btn sm pri" onClick={() => { setOpen(true); setMsg(""); }} data-testid="addon-open">Log an add-on</button>}</div>
      <p className="small mut">Client asked for something extra on site? Log it here. The office prices and approves it. Works without signal: it sends itself when you're back online.</p>
      {msg && <p className="flash ok" role="status">{msg}</p>}
      {open && (
        <form className="inl" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true);
          const f = new FormData(e.currentTarget);
          const file = f.get("photo");
          let photo: Blob | null = null;
          try { if (file instanceof File && file.size) photo = await shrinkPhoto(file); } catch { /* photo is optional */ }
          const title = String(f.get("title") ?? "").trim();
          await enqueue({ key: newKey(), url: "/api/job/addon", at: new Date().toISOString(), label: `Add-on: ${title}`, photo,
            body: { event, title, qty: Number(f.get("qty") || 1), note: String(f.get("note") ?? "") } });
          setBusy(false); setOpen(false); setMsg("Add-on saved. It goes to the office for a price.");
        }}>
          <label className="f">What was added<input name="title" required maxLength={200} placeholder="e.g. Extra wireless mic" data-testid="addon-title" /></label>
          <label className="f short">Qty<input name="qty" type="number" min="0.25" step="0.25" defaultValue={1} required data-testid="addon-qty" /></label>
          <label className="f">Note<input name="note" maxLength={1000} placeholder="Who asked, where, how long" /></label>
          <label className="f">Photo (optional)<input name="photo" type="file" accept="image/*" capture="environment" /></label>
          <div className="row"><button className="btn pri sm" disabled={busy} data-testid="addon-save">{busy ? "Saving…" : "Save add-on"}</button>
            <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      )}
    </section>
  );
}
