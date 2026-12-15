// Offline show-day page core (plain JavaScript: this page must run with no network and no build step). Reads and cleans
// the encrypted store written by src/lib/offline-store.ts (same record format; parity is tested). Nothing here fetches.
export const SNAPSHOT_VERSION = 1;
export const DB = "mavs-offline", STORE = "kv";

export function usable(s, { userId, deviceNow, downloadedAtDevice, elapsedMs = 0 }) {
  if (!s || s.v !== SNAPSHOT_VERSION) return { show: false, reason: "version" };
  if (s.userId !== userId) return { show: false, reason: "other-user" };
  const byClock = s.generatedAt + Math.max(0, deviceNow - downloadedAtDevice);
  const now = Math.max(byClock, s.generatedAt + Math.max(0, elapsedMs), deviceNow < downloadedAtDevice ? Infinity : 0);
  if (now >= s.expiresAt) return { show: false, reason: "expired" };
  const phonesGone = s.phonesExpireAt !== null && now >= s.phonesExpireAt;
  return { show: true, snapshot: phonesGone ? { ...s, phones: [], phonesExpireAt: null } : s, asOf: s.generatedAt, phonesRemoved: phonesGone };
}

/** Read every stored copy for the device's bound account; delete expired, foreign, unreadable or tampered copies and
 *  permanently remove phone numbers past their limit. Returns what may be shown. */
export async function readAll(kv, subtle, { deviceNow, elapsedMs = 0 }) {
  const owner = await kv.get("owner"); const key = await kv.get("key"); const out = [];
  for (const k of await kv.keys()) {
    if (!k.startsWith("snap:")) continue;
    const r = await kv.get(k);
    if (!owner || !key) { await kv.del(k); continue; }
    let s;
    try { s = JSON.parse(new TextDecoder().decode(await subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(r.iv) }, key, r.ct))); }
    catch { await kv.del(k); continue; }
    const u = usable(s, { userId: owner, deviceNow, downloadedAtDevice: r.downloadedAtDevice, elapsedMs });
    if (!u.show) { await kv.del(k); continue; }
    if (u.phonesRemoved && s.phones.length) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(u.snapshot)));
      await kv.set(k, { ...r, iv, ct });
    }
    out.push(u);
  }
  return out.sort((a, b) => a.snapshot.dates[0].localeCompare(b.snapshot.dates[0]));
}
export async function wipeAll(kv) { for (const k of await kv.keys()) await kv.del(k); }

/** IndexedDB key-value adapter (browser). */
export function idbKV(db) {
  const tx = (mode, fn) => new Promise((res, rej) => { const t = db.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); });
  return { get: (k) => tx("readonly", (s) => s.get(k)), set: (k, v) => tx("readwrite", (s) => s.put(v, k)), del: (k) => tx("readwrite", (s) => s.delete(k)),
    keys: () => tx("readonly", (s) => s.getAllKeys()).then((ks) => (ks ?? []).map(String)) };
}
export function openDB() {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
