import type { KV } from "@/lib/offline-store";
// IndexedDB adapter for the offline store (browser only). Same database and record format as public/offline/core.mjs.
export const OFFLINE_DB = "mavs-offline";
const STORE = "kv";
export function openOfflineDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => { const r = indexedDB.open(OFFLINE_DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
export function idbKV(db: IDBDatabase): KV {
  const tx = <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void) => new Promise<T | undefined>((res, rej) => {
    const t = db.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); t.oncomplete = () => res(r ? r.result : undefined); t.onerror = () => rej(t.error); });
  return { get: (k) => tx("readonly", (s) => s.get(k)), set: async (k, v) => { await tx("readwrite", (s) => s.put(v, k)); }, del: async (k) => { await tx("readwrite", (s) => s.delete(k)); },
    keys: async () => ((await tx("readonly", (s) => s.getAllKeys())) ?? []).map(String) };
}
/** Remove everything offline from this device: the database (key included) and the /offline/ service worker. */
export async function purgeOfflineDevice(): Promise<void> {
  try { await new Promise<void>((res) => { const r = indexedDB.deleteDatabase(OFFLINE_DB); r.onsuccess = r.onerror = r.onblocked = () => res(); }); } catch { /* no IndexedDB */ }
  try { for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) if (new URL(reg.scope).pathname.startsWith("/offline/")) await reg.unregister(); } catch { /* none */ }
}
