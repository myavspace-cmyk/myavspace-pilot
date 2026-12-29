// Offline queue for crew actions on phones (owner decision: "queue and send later").
// Each item carries a unique key and the time it was tapped; the server treats a repeated key as already done,
// so retrying after a dropped connection never records anything twice.
// Stored in IndexedDB on this device only. Retries on reconnect, when the page becomes visible, and every 30 s.

export type QueueItem = {
  key: string;            // uuid, also the idempotency key on the server
  url: "/api/job/addon" | "/api/job/attendance";
  body: Record<string, unknown>;
  at: string;             // ISO time of the tap
  label: string;          // shown in the "waiting to send" list
  photo?: Blob | null;    // add-on photo, uploaded before the add-on is sent
  tries: number;
  lastError?: string;
};

const DB = "mavs-offline", STORE = "queue";
const EVT = "mavs:queue-changed";

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(req ? (req as IDBRequest<T>).result : undefined); };
    t.onerror = () => { db.close(); rej(t.error); };
  });
}
const changed = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(EVT)); };

export async function queued(): Promise<QueueItem[]> {
  try { return ((await tx<QueueItem[]>("readonly", (s) => s.getAll())) ?? []).sort((a, b) => a.at.localeCompare(b.at)); }
  catch { return []; }
}
export async function enqueue(item: Omit<QueueItem, "tries">) {
  await tx("readwrite", (s) => s.put({ ...item, tries: 0 }));
  changed();
  void flush();
}
async function drop(key: string) { await tx("readwrite", (s) => s.delete(key)); changed(); }
async function save(item: QueueItem) { await tx("readwrite", (s) => s.put(item)); }

/** Outcome of one send: done (or already done), keep for later (offline / server busy), or refused for good. */
export type SendResult = "done" | "retry" | { refused: string };
export function classify(status: number, error?: string): SendResult {
  if (status >= 200 && status < 300) return "done";
  if (status === 409) return "done"; // already recorded
  if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) return "retry";
  return { refused: error || "Could not be recorded." };
}

let running = false;
/** Sends everything waiting, oldest first. Refused items stay listed (with the reason) until the person dismisses them. */
export async function flush(upload?: (item: QueueItem) => Promise<string | null>): Promise<void> {
  if (running || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  running = true;
  try {
    for (const item of await queued()) {
      if (item.lastError && item.tries > 0 && item.lastError.startsWith("!")) continue; // refused; waits for the person
      let body = item.body;
      if (item.photo && upload) {
        const path = await upload(item).catch(() => null);
        if (!path) { await save({ ...item, tries: item.tries + 1, lastError: "Photo not sent yet" }); break; }
        body = { ...body, photo_path: path };
        await save({ ...item, photo: null, body });
      }
      let result: SendResult;
      try {
        const r = await fetch(item.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, key: item.key, at: item.at }) });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        result = classify(r.status, j.error);
      } catch { result = "retry"; }
      if (result === "done") await drop(item.key);
      else if (result === "retry") { await save({ ...item, body, photo: null, tries: item.tries + 1, lastError: "Waiting for signal" }); break; }
      else await save({ ...item, body, photo: null, tries: item.tries + 1, lastError: "!" + result.refused });
    }
  } finally { running = false; changed(); }
}
export async function dismiss(key: string) { await drop(key); }

let started = false;
/** Start background retries once per page. */
export function startQueue(upload?: (item: QueueItem) => Promise<string | null>) {
  if (started || typeof window === "undefined") return;
  started = true;
  const go = () => void flush(upload);
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") go(); });
  setInterval(go, 30_000);
  go();
}
export const QUEUE_EVENT = EVT;

/** Shrinks a photo to at most 1280 px on the long side, as JPEG, before it is stored or sent. */
export async function shrinkPhoto(file: File, max = 1280): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Photo could not be read"))), "image/jpeg", 0.8));
}
