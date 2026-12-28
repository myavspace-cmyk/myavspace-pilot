"use client";
import { useEffect, useSyncExternalStore } from "react";

// One shared, live unread count for every badge on the page (sidebar, phone drawer, bottom bar).
// Fresh from the server on every page render, then refreshed: every 30 s while the tab is visible, when the tab
// comes back into view, when a phone alert arrives (message from public/sw.js), and on a "mavs:unread-refresh" event.
// A failed refresh keeps the last known count.
const POLL_MS = 30_000;
let value = 0;
let synced = false; // false until the first server count is applied (keeps hydration identical to the server render)
let stamp = "";
let started = false;
let inflight = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function setUnread(n: number) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  synced = true;
  if (v !== value) { value = v; emit(); }
}

export async function refreshUnread() {
  if (inflight || document.visibilityState === "hidden") return;
  inflight = true;
  try {
    const r = await fetch("/api/notifications/unread", { cache: "no-store", credentials: "same-origin" });
    if (r.ok && (r.headers.get("content-type") || "").includes("application/json")) {
      const { count } = (await r.json()) as { count: number | null };
      if (typeof count === "number") setUnread(count);
    }
  } catch { /* offline: keep the last count */ } finally { inflight = false; }
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.setInterval(refreshUnread, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshUnread(); });
  window.addEventListener("focus", refreshUnread);
  window.addEventListener("mavs:unread-refresh", refreshUnread);
  navigator.serviceWorker?.addEventListener("message", (e: MessageEvent) => { if (e.data?.type === "mavs-notify") refreshUnread(); });
}

// initial: the server's count for this render. at: that render's time, so every new server render (for example right
// after marking notifications read) replaces whatever the last poll said, even if the number itself is unchanged.
export function useUnread(initial: number, at: string) {
  useEffect(() => { if (at !== stamp) { stamp = at; setUnread(initial); } start(); }, [initial, at]);
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => (synced ? value : initial), () => initial);
}

export const getUnread = () => value;
export const badgeText = (n: number) => (n > 99 ? "99+" : String(n));
