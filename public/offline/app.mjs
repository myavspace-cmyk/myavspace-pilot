// Offline show-day page (shell). Shows the device's stored copies with an "as of" banner; cleans up on every open and
// on reconnect (revocation and account switch via /api/offline/status). Renders with textContent only (no HTML strings).
import { readAll, wipeAll, idbKV, openDB } from "./core.mjs";

const $ = (sel) => document.querySelector(sel);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const time = (ms) => new Date(ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const hhmm = (t) => (t ?? "").slice(0, 5);

async function reconnectCheck(kv) {
  if (!navigator.onLine) return;
  const events = (await kv.keys()).filter((k) => k.startsWith("snap:")).map((k) => k.slice(5));
  try {
    const r = await fetch("/api/offline/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }), credentials: "same-origin", cache: "no-store" });
    if (r.status === 401 || r.status === 404) { await wipeAll(kv); return; }          // signed out, or offline access turned off
    if (!r.ok) return;
    const b = await r.json();
    if (b.userId && b.userId !== (await kv.get("owner"))) { await wipeAll(kv); return; } // another account signed in on this device
    for (const e of b.wipe ?? []) await kv.del(`snap:${e}`);
  } catch { /* still offline */ }
}

function render(list) {
  const root = $("#copies"); root.replaceChildren();
  $("#empty").hidden = list.length > 0;
  for (const { snapshot: s, asOf, phonesRemoved } of list) {
    const card = el("section", null, "card");
    card.append(el("p", `Offline copy as of ${time(asOf)}. It may be out of date: check changes with your lead.`, "banner"));
    const calls = s.myCalls.length ? s.myCalls : [];
    if (calls.length) { card.append(el("h2", calls[0].event_name)); for (const c of calls) card.append(el("p", `${day(c.work_date)} · call ${hhmm(c.call_time)} · ${c.hours} h · ${c.position}${c.room ? ` · ${c.room}` : ""}${c.location ? ` · report to ${c.location}` : ""}${c.change_pending ? " · call change pending" : ""}`)); }
    if (s.roster.length) {
      card.append(el("h3", "Crew"));
      const phone = new Map(s.phones.map((p) => [p.offer_id, p.phone]));
      const ul = el("ul");
      for (const r of s.roster) { const li = el("li", `${r.crew_name} · ${r.position} · ${day(r.work_date)} ${hhmm(r.call_time)} · ${r.checked_out ? "out" : r.checked_in ? "in" : "not in"}`); if (phone.get(r.offer_id)) { li.append(" · "); const a = el("a", phone.get(r.offer_id)); a.href = `tel:${phone.get(r.offer_id).replace(/[^+\d]/g, "")}`; li.append(a); } ul.append(li); }
      card.append(ul);
      if (phonesRemoved) card.append(el("p", "Phone numbers were removed from this copy after 24 hours.", "note"));
    }
    if (s.openPositions.length) { card.append(el("h3", "Open positions")); const ul = el("ul"); for (const p of s.openPositions) ul.append(el("li", `${p.position} · ${day(p.work_date)} · ${p.open} open`)); card.append(ul); }
    if (s.gear) { card.append(el("h3", "Gear")); const ul = el("ul"); for (const g of s.gear) ul.append(el("li", `${g.section}: ${g.qty} ${g.status}`)); card.append(ul); }
    card.append(el("p", `This copy is deleted automatically ${time(s.expiresAt)} at the latest.`, "note"));
    root.append(card);
  }
}

// One connection at a time; closed whenever anything asks to delete the database (purge, another tab).
let conn = null;
async function kvNow() {
  if (!conn) { conn = await openDB(); conn.onversionchange = () => { conn.close(); conn = null; render([]); }; }
  return idbKV(conn);
}
function clearView() { render([]); if (conn) { conn.close(); conn = null; } }
// A purge in another tab while this one was suspended (or the broadcast was missed): localStorage is shared and
// readable offline. Never show anything while a purge is pending or if one happened since this page loaded.
const LOADED_AT = Date.now();
function purgedSinceLoad() {
  try { return localStorage.getItem("mavs-offline-purge-pending") === "1" || Number(localStorage.getItem("mavs-offline-purged-at") ?? 0) >= LOADED_AT; }
  catch { return false; }
}

async function main() {
  const started = performance.now();
  const show = async () => {
    if (purgedSinceLoad()) { clearView(); return; }
    const kv = await kvNow();
    render(await readAll(kv, crypto.subtle, { deviceNow: Date.now(), elapsedMs: performance.now() - started }));
  };
  const recheck = async () => { try { await reconnectCheck(await kvNow()); } catch { /* offline */ } await show(); };
  // Other tabs: a purge (sign-out, feature off) or a different account clears this page at once.
  try {
    const bc = new BroadcastChannel("mavs-offline");
    bc.onmessage = async (e) => {
      if (e.data?.type === "purge") { clearView(); return; }
      if (e.data?.type === "account") { const kv = await kvNow(); if (e.data.userId !== (await kv.get("owner"))) { await wipeAll(kv); clearView(); } }
    };
  } catch { /* no BroadcastChannel: focus and reconnect checks still apply */ }
  addEventListener("storage", (e) => { if (e.key === "mavs-offline-purged-at" || e.key === "mavs-offline-purge-pending") { if (purgedSinceLoad()) clearView(); } });
  addEventListener("pageshow", (e) => { if (purgedSinceLoad()) clearView(); else if (e.persisted) void recheck(); });   // back/forward cache resume
  await recheck();
  setInterval(show, 60_000);                                   // expiry while the page stays open
  addEventListener("online", recheck);                          // revocation and account switch on reconnect
  addEventListener("focus", recheck);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void recheck(); });
}
main().catch(() => { $("#empty").hidden = false; });
