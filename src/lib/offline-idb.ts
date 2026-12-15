import type { KV } from "@/lib/offline-store";
// IndexedDB adapter, cross-tab coordination and device purge for offline show-day copies (browser only).
// Same database and record format as public/offline/core.mjs.
export const OFFLINE_DB = "mavs-offline";
export const OFFLINE_CHANNEL = "mavs-offline";
export const PURGE_PENDING = "mavs-offline-purge-pending";
export const SHELL_CACHE_PREFIX = "offline-shell";
/** Set (to a timestamp) at the start of every purge. Tabs that were suspended or missed the broadcast see it on resume. */
export const PURGED_AT = "mavs-offline-purged-at";
const STORE = "kv";

export type OfflineMessage = { type: "purge" } | { type: "account"; userId: string | null };
export function announce(msg: OfflineMessage, BC: typeof BroadcastChannel | undefined = globalThis.BroadcastChannel): void {
  try { if (BC) { const c = new BC(OFFLINE_CHANNEL); c.postMessage(msg); c.close(); } } catch { /* unsupported */ }
}

export function openOfflineDB(idb: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = idb.open(OFFLINE_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    // Never hold a connection open against a deletion (ours, from another tab, or a purge): close and let it proceed.
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("blocked"));
  });
}
export function idbKV(db: IDBDatabase): KV {
  const tx = <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void) => new Promise<T | undefined>((res, rej) => {
    const t = db.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); t.oncomplete = () => res(r ? r.result : undefined); t.onerror = () => rej(t.error); });
  return { get: (k) => tx("readonly", (s) => s.get(k)), set: async (k, v) => { await tx("readwrite", (s) => s.put(v, k)); }, del: async (k) => { await tx("readwrite", (s) => s.delete(k)); },
    keys: async () => ((await tx("readonly", (s) => s.getAllKeys())) ?? []).map(String) };
}

export type PurgeEnv = {
  idb?: IDBFactory; caches?: CacheStorage; sw?: { getRegistrations(): Promise<readonly { scope: string; unregister(): Promise<boolean> }[]> };
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">; BC?: typeof BroadcastChannel; waitMs?: number;
};
export type PurgeResult = { complete: boolean; database: "deleted" | "blocked-cleared" | "blocked" | "error" | "absent"; caches: boolean; worker: boolean };

/** Delete the database, waiting up to waitMs if another connection blocks it. "blocked" is NOT success. */
function deleteDb(idb: IDBFactory, waitMs: number): Promise<"deleted" | "blocked" | "error"> {
  return new Promise((res) => {
    let done = false; const finish = (v: "deleted" | "blocked" | "error") => { if (!done) { done = true; res(v); } };
    try {
      const r = idb.deleteDatabase(OFFLINE_DB);
      r.onsuccess = () => finish("deleted"); r.onerror = () => finish("error");
      r.onblocked = () => setTimeout(() => finish("blocked"), waitMs);           // may still succeed within waitMs
    } catch { finish("error"); }
  });
}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms))]);
}

/** Remove every offline trace from this device: tell other tabs, delete the database (key included), delete the
 *  shell caches and unregister the /offline/ worker. If deletion is blocked, clear every record instead (nothing stays
 *  readable) and leave a marker so the next page load retries. Reports exactly what happened. */
export async function purgeOfflineDevice(env: PurgeEnv = {}): Promise<PurgeResult> {
  const idb = env.idb ?? (globalThis.indexedDB as IDBFactory | undefined), waitMs = env.waitMs ?? 3000;
  const store = env.storage ?? (globalThis.localStorage as Storage | undefined);
  try { store?.setItem(PURGE_PENDING, "1"); store?.setItem(PURGED_AT, String(Date.now())); } catch { /* storage unavailable */ }
  announce({ type: "purge" }, env.BC ?? globalThis.BroadcastChannel);
  let database: PurgeResult["database"] = "absent";
  if (idb) {
    // 1. Clear every record first (owner, encryption key, copies). This works while other tabs hold connections,
    //    and must happen BEFORE deleteDatabase: once a deletion is pending, a new open waits behind it.
    const cleared = await withTimeout(openOfflineDB(idb).then(async (db) => { const kv = idbKV(db); for (const k of await kv.keys()) await kv.del(k); db.close(); return true; }).catch(() => false), waitMs);
    // 2. Then delete the database itself. Blocked (another tab, e.g. suspended, still holds it) is not success.
    const d = await deleteDb(idb, waitMs);
    database = d === "deleted" ? "deleted" : cleared === true ? "blocked-cleared" : d;
  }
  let cachesOk = true;
  try { const c = env.caches ?? (globalThis.caches as CacheStorage | undefined); if (c) for (const k of await c.keys()) if (k.startsWith(SHELL_CACHE_PREFIX)) cachesOk = (await c.delete(k)) && cachesOk; }
  catch { cachesOk = false; }
  let worker = true;
  try { const sw = env.sw ?? (globalThis.navigator as Navigator | undefined)?.serviceWorker; if (sw) for (const reg of await sw.getRegistrations()) if (new URL(reg.scope).pathname.startsWith("/offline/")) worker = (await reg.unregister()) && worker; }
  catch { worker = false; }
  const complete = (database === "deleted" || database === "absent") && cachesOk && worker;
  try { if (complete) store?.removeItem(PURGE_PENDING); else store?.setItem(PURGE_PENDING, "1"); } catch { /* storage unavailable */ }
  return { complete, database, caches: cachesOk, worker };
}
