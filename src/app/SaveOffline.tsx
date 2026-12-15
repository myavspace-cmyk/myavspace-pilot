"use client";
import { useState } from "react";
import { OfflineStore } from "@/lib/offline-store";
import { openOfflineDB, idbKV, announce } from "@/lib/offline-idb";

// "Save for offline" (Show Day, freelancer home, schedule, staff home). Rendered only when offline access is on (the
// page decides). Downloads this person's copy (the server decides what's in it), stores it encrypted, and installs the
// /offline/ service worker. The copy is stored only after the whole response arrived and parsed: an interrupted
// download stores nothing.
export default function SaveOffline({ eventId, label }: { eventId: string; label?: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  async function save() {
    setState("saving");
    try {
      const r = await fetch(`/api/offline/snapshot?event=${encodeURIComponent(eventId)}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const snap = await r.json();
      if (!snap || snap.eventId !== eventId || typeof snap.userId !== "string") throw new Error("unexpected copy");
      const db = await openOfflineDB();
      try {
        const store = new OfflineStore(idbKV(db));
        const before = await idbKV(db).get("owner");
        await store.bindUser(snap.userId);                   // another account's copies are wiped first
        if (before && before !== snap.userId) announce({ type: "account", userId: snap.userId });
        await store.save(snap, Date.now());
      } finally { db.close(); }
      await navigator.serviceWorker?.register("/offline/sw.js", { scope: "/offline/" });
      setState("saved");
    } catch { setState("error"); }
  }
  return (
    <div className="small" data-testid="save-offline">
      <button className="btn sm" onClick={save} disabled={state === "saving"} aria-label={label ? `Save ${label} for offline` : undefined}>{state === "saving" ? "Saving…" : "Save for offline"}</button>{" "}
      {state === "saved" && <span>Saved. Open <a href="/offline/index.html">your offline copy</a> if you lose signal. It&apos;s deleted automatically after the show.</span>}
      {state === "error" && <span role="alert">Couldn&apos;t save an offline copy. Try again with signal.</span>}
      {state === "idle" && <span className="mut">Keeps today&apos;s and tomorrow&apos;s details on this device for a short time.</span>}
    </div>
  );
}
