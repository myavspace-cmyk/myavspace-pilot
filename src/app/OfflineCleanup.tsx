"use client";
import { useEffect } from "react";
import { purgeOfflineDevice, openOfflineDB, idbKV } from "@/lib/offline-idb";

// Runs on every page. Offline access off -> purge this device (database, key, service worker), so turning the
// feature off removes copies on each device's next visit. On -> once per browser session, ask the server which copies
// to keep: signed out or another account signed in -> wipe all; no longer on a show -> wipe that show.
export default function OfflineCleanup({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) { void purgeOfflineDevice(); return; }
    if (sessionStorage.getItem("mavs-offline-checked")) return;
    void (async () => {
      try {
        const kv = idbKV(await openOfflineDB());
        const events = (await kv.keys()).filter((k) => k.startsWith("snap:")).map((k) => k.slice(5));
        const owner = await kv.get("owner");
        if (!events.length && !owner) { sessionStorage.setItem("mavs-offline-checked", "1"); return; }
        const r = await fetch("/api/offline/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }), cache: "no-store" });
        if (r.status === 401 || r.status === 404) { await purgeOfflineDevice(); return; }
        if (!r.ok) return;
        const b = await r.json() as { wipe?: string[]; userId?: string | null };
        if (b.userId && b.userId !== owner) { await purgeOfflineDevice(); return; }
        for (const e of b.wipe ?? []) await kv.del(`snap:${e}`);
        sessionStorage.setItem("mavs-offline-checked", "1");
      } catch { /* try again next page */ }
    })();
  }, [enabled]);
  return null;
}
