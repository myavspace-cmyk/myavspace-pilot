"use client";
import { useEffect } from "react";
import { purgeOfflineDevice, openOfflineDB, idbKV, announce, PURGE_PENDING } from "@/lib/offline-idb";

// Runs on every page.
// - A purge left incomplete earlier (blocked deletion) is retried first.
// - Offline access off -> purge this device (database, key, shell caches, service worker).
// - On -> once per browser session ask the server which copies to keep: signed out (401), feature off (404) or another
//   account signed in -> purge and tell other tabs; a show the person left -> wipe that show.
// - Signing out (the sign-out form) purges immediately and tells other tabs.
export default function OfflineCleanup({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    const onSubmit = (e: Event) => {
      const f = e.target as HTMLFormElement | null;
      if (f?.action && new URL(f.action, location.href).pathname === "/auth/signout") void purgeOfflineDevice();
    };
    document.addEventListener("submit", onSubmit, true);
    void (async () => {
      let pending = false; try { pending = localStorage.getItem(PURGE_PENDING) === "1"; } catch { /* none */ }
      if (pending || !enabled) { await purgeOfflineDevice(); return; }
      if (sessionStorage.getItem("mavs-offline-checked")) return;
      let db: IDBDatabase | null = null;
      try {
        db = await openOfflineDB(); const kv = idbKV(db);
        const events = (await kv.keys()).filter((k) => k.startsWith("snap:")).map((k) => k.slice(5));
        const owner = (await kv.get("owner")) as string | undefined;
        db.close(); db = null;
        if (!events.length && !owner) { sessionStorage.setItem("mavs-offline-checked", "1"); return; }
        const r = await fetch("/api/offline/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }), cache: "no-store" });
        if (r.status === 401 || r.status === 404) { await purgeOfflineDevice(); return; }
        if (!r.ok) return;
        const b = await r.json() as { wipe?: string[]; userId?: string | null };
        if (b.userId && b.userId !== owner) { announce({ type: "account", userId: b.userId }); await purgeOfflineDevice(); return; }
        if (b.wipe?.length) { db = await openOfflineDB(); const kv2 = idbKV(db); for (const e of b.wipe) await kv2.del(`snap:${e}`); }
        sessionStorage.setItem("mavs-offline-checked", "1");
      } catch { /* try again on the next page */ } finally { db?.close(); }
    })();
    return () => document.removeEventListener("submit", onSubmit, true);
  }, [enabled]);
  return null;
}
