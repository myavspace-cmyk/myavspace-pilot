"use client";
import { useState } from "react";
import { OfflineStore } from "@/lib/offline-store";
import { openOfflineDB, idbKV } from "@/lib/offline-idb";

// "Save for offline" on Show Day. Rendered only when offline access is on (the page decides). Downloads this person's
// copy (server decides what's in it), stores it encrypted, and installs the /offline/ service worker.
export default function SaveOffline({ eventId }: { eventId: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  async function save() {
    setState("saving");
    try {
      const r = await fetch(`/api/offline/snapshot?event=${encodeURIComponent(eventId)}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const snap = await r.json();
      const store = new OfflineStore(idbKV(await openOfflineDB()));
      await store.bindUser(snap.userId);                     // another account's copies are wiped first
      await store.save(snap, Date.now());
      await navigator.serviceWorker?.register("/offline/sw.js", { scope: "/offline/" });
      setState("saved");
    } catch { setState("error"); }
  }
  return (
    <div className="small" data-testid="save-offline">
      <button className="btn sm" onClick={save} disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save for offline"}</button>{" "}
      {state === "saved" && <span>Saved. Open <a href="/offline/index.html">your offline copy</a> if you lose signal. It&apos;s deleted automatically after the show.</span>}
      {state === "error" && <span role="alert">Couldn&apos;t save an offline copy. Try again with signal.</span>}
      {state === "idle" && <span className="mut">Keeps today&apos;s and tomorrow&apos;s details on this device for a short time.</span>}
    </div>
  );
}
