"use client";
import { useEffect } from "react";

// MAVS Admin pages: lock the screen after 15 minutes without activity. The database enforces the same limit;
// while someone is active (typing a long form, say) a light ping every few minutes keeps the admin session alive.
const IDLE_MS = 15 * 60_000;
const PING_MS = 4 * 60_000;

export default function AdminIdle() {
  useEffect(() => {
    let last = Date.now(); let lastPing = Date.now();
    const lock = () => { window.location.href = `/mavs-admin/verify?mode=unlock&next=${encodeURIComponent(location.pathname + location.search)}`; };
    const activity = () => {
      last = Date.now();
      if (Date.now() - lastPing > PING_MS) {
        lastPing = Date.now();
        fetch("/api/admin-ping", { method: "POST", cache: "no-store" }).then((r) => r.json()).then((j: { state?: string }) => { if (j.state && j.state !== "ok") lock(); }).catch(() => {});
      }
    };
    const t = setInterval(() => { if (Date.now() - last > IDLE_MS) lock(); }, 15_000);
    const ev = ["pointerdown", "keydown", "scroll", "pointermove"] as const;
    ev.forEach((e) => window.addEventListener(e, activity, { passive: true }));
    return () => { clearInterval(t); ev.forEach((e) => window.removeEventListener(e, activity)); };
  }, []);
  return null;
}
