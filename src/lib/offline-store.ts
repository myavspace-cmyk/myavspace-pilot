// Device-side store for offline show-day snapshots (phase 1). Encrypted at rest with AES-GCM using a non-extractable
// WebCrypto key; bound to one signed-in person. Expired snapshots are deleted, and phone numbers past their 24-hour
// limit are deleted permanently (the record is rewritten without them), not merely hidden. Storage is pluggable:
// IndexedDB in the browser, an in-memory map in tests. Ships disabled with the rest of offline_showday.
import { usableSnapshot, type Snapshot } from "@/lib/offline-snapshot";

export interface KV { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void>; del(k: string): Promise<void>; keys(): Promise<string[]> }
type Rec = { eventId: string; iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer; downloadedAtDevice: number };
const OWNER = "owner", KEY = "key", SNAP = (e: string) => `snap:${e}`;

export class OfflineStore {
  constructor(private kv: KV, private subtle: SubtleCrypto = globalThis.crypto.subtle) {}

  /** Call on every sign-in and app start. A different person (or none) wipes everything first. */
  async bindUser(userId: string | null): Promise<void> {
    const owner = await this.kv.get(OWNER);
    if (owner !== userId) { await this.wipeAll(); if (userId) await this.kv.set(OWNER, userId); }
  }
  async wipeAll(): Promise<void> { for (const k of await this.kv.keys()) await this.kv.del(k); }
  async wipe(eventIds: string[]): Promise<void> { for (const e of eventIds) await this.kv.del(SNAP(e)); }

  private async key(): Promise<CryptoKey> {
    const k = await this.kv.get(KEY) as CryptoKey | undefined;
    if (k) return k;
    const n = await this.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); // non-extractable
    await this.kv.set(KEY, n); return n;
  }
  async save(s: Snapshot, deviceNow: number): Promise<void> {
    if (await this.kv.get(OWNER) !== s.userId) throw new Error("snapshot belongs to another account");
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const ct = await this.subtle.encrypt({ name: "AES-GCM", iv }, await this.key(), new TextEncoder().encode(JSON.stringify(s)));
    await this.kv.set(SNAP(s.eventId), { eventId: s.eventId, iv, ct, downloadedAtDevice: deviceNow } satisfies Rec);
  }
  /** Returns a snapshot fit to show, enforcing expiry and the phone limit on storage as well as on display. */
  async load(eventId: string, opts: { userId: string; deviceNow: number; elapsedMs?: number }): Promise<{ snapshot: Snapshot; asOf: number } | null> {
    if (await this.kv.get(OWNER) !== opts.userId) { await this.wipeAll(); return null; }
    const r = await this.kv.get(SNAP(eventId)) as Rec | undefined; if (!r) return null;
    let s: Snapshot;
    try { s = JSON.parse(new TextDecoder().decode(await this.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(r.iv) }, await this.key(), r.ct))); }
    catch { await this.kv.del(SNAP(eventId)); return null; }                   // unreadable or tampered: delete
    const u = usableSnapshot(s, { userId: opts.userId, deviceNow: opts.deviceNow, downloadedAtDevice: r.downloadedAtDevice, elapsedMs: opts.elapsedMs });
    if (!u.show) { await this.kv.del(SNAP(eventId)); return null; }           // expired, other user or old version: delete
    if (u.phonesRemoved && s.phones.length) {                                  // permanently remove phone numbers
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const ct = await this.subtle.encrypt({ name: "AES-GCM", iv }, await this.key(), new TextEncoder().encode(JSON.stringify(u.snapshot)));
      await this.kv.set(SNAP(eventId), { ...r, iv, ct });
    }
    return { snapshot: u.snapshot, asOf: u.asOf };
  }
  /** Sweep every stored snapshot (app start, offline page open, reconnect). */
  async sweep(opts: { userId: string; deviceNow: number; elapsedMs?: number }): Promise<void> {
    for (const k of await this.kv.keys()) if (k.startsWith("snap:")) await this.load(k.slice(5), opts);
  }
  /** Raw stored record, for tests and diagnostics (still encrypted). */
  async raw(eventId: string): Promise<unknown> { return this.kv.get(SNAP(eventId)); }
}

export function memoryKV(): KV & { m: Map<string, unknown> } {
  const m = new Map<string, unknown>();
  return { m, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); }, keys: async () => [...m.keys()] };
}
