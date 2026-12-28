// MyAVSpace phone-ping worker. pg_cron (public.push_kick) calls this about once a minute while pings are waiting.
// It claims due pings per person (public.push_claim) and sends ONE content-free Web Push to each of that person's
// devices. The push only wakes the device; the app's service worker then fetches the pings over the person's own
// signed-in session. Push services never see any notification text.
//
// Secrets (Supabase Edge Function secrets only; never in the repo, Vercel or the browser):
//   PUSH_WORKER_SECRET  shared with Vault 'push_worker_secret'
//   VAPID_PUBLIC_KEY    base64url, 65-byte uncompressed P-256 point (also NEXT_PUBLIC_VAPID_PUBLIC_KEY in Vercel)
//   VAPID_PRIVATE_KEY   base64url, 32-byte P-256 private scalar
//   VAPID_SUBJECT       mailto: address push services can contact, e.g. mailto:support@myavspace.com
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "jsr:@supabase/supabase-js@2";

type Device = { id: string; endpoint: string };
type Batch = { user_id: string; ids: number[]; urgent: boolean; devices: Device[] };

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const BUDGET_MS = 40_000;
// Same list as public.push_endpoint_ok: the worker only ever calls real push services.
const ENDPOINT_OK = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);

let signingKey: CryptoKey | null = null;
async function key(): Promise<CryptoKey> {
  if (signingKey) return signingKey;
  const pub = unb64u(env("VAPID_PUBLIC_KEY"));
  const d = unb64u(env("VAPID_PRIVATE_KEY"));
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw new Error("VAPID keys are not valid P-256 keys");
  signingKey = await crypto.subtle.importKey("jwk",
    { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: b64u(d), ext: false },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return signingKey;
}

// VAPID (RFC 8292): an ES256 JWT for the push service's origin, reused for up to 11 hours.
const jwts = new Map<string, { t: string; exp: number }>();
async function vapid(audience: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const hit = jwts.get(audience);
  if (hit && hit.exp - now > 3600) return hit.t;
  const exp = now + 12 * 3600;
  const head = b64u(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(utf8(JSON.stringify({ aud: audience, exp, sub: env("VAPID_SUBJECT") })));
  // WebCrypto ECDSA returns the raw r||s signature, which is exactly the JWS ES256 format.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await key(), utf8(`${head}.${body}`)));
  const t = `${head}.${body}.${b64u(sig)}`;
  jwts.set(audience, { t, exp });
  return t;
}

type Result = { ok: boolean; gone?: boolean; permanent?: boolean; error?: string };
async function ping(endpoint: string, urgent: boolean): Promise<Result> {
  if (!ENDPOINT_OK.test(endpoint)) return { ok: false, gone: true, error: "endpoint not allowed" };
  try {
    const r = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${await vapid(new URL(endpoint).origin)}, k=${env("VAPID_PUBLIC_KEY")}`,
        TTL: urgent ? "3600" : "21600",
        Urgency: urgent ? "high" : "normal",
        Topic: "mavs", // later pings replace an undelivered earlier one; the device fetches everything waiting anyway
        "Content-Length": "0",
      },
    });
    await r.body?.cancel();
    if (r.status >= 200 && r.status < 300) return { ok: true };
    if (r.status === 404 || r.status === 410) return { ok: false, gone: true, error: `${r.status}` };
    // 429 and 5xx are worth retrying; 400/401/403/413 mean a setup problem (keys, subject) that retrying won't fix.
    return { ok: false, permanent: r.status >= 400 && r.status < 500 && r.status !== 429, error: `${r.status} ${r.statusText}`.trim() };
  } catch (e) {
    return { ok: false, error: `Network error: ${(e as Error).message}` };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!sameSecret(req.headers.get("x-worker-secret") ?? "", env("PUSH_WORKER_SECRET"))) return new Response("Unauthorized", { status: 401 });
  if (!env("VAPID_PUBLIC_KEY") || !env("VAPID_PRIVATE_KEY") || !env("VAPID_SUBJECT").startsWith("mailto:")) {
    return Response.json({ error: "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT (mailto:) not set" }, { status: 503 });
  }
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const started = Date.now();
  let sent = 0, failed = 0;
  while (Date.now() - started < BUDGET_MS) {
    const { data, error } = await db.rpc("push_claim", { p_limit: 50 });
    if (error) return Response.json({ error: error.message, sent, failed }, { status: 500 });
    const batches = (data ?? []) as Batch[];
    if (!batches.length) break;
    for (const b of batches) {
      if (!b.devices.length) {
        await db.rpc("push_mark", { p_ids: b.ids, p_ok: false, p_error: "no devices", p_permanent: true });
        failed++;
        continue;
      }
      const results = await Promise.all(b.devices.map(async (d) => {
        const r = await ping(d.endpoint, b.urgent);
        await db.rpc("push_device_result", { p_id: d.id, p_ok: r.ok, p_gone: !!r.gone });
        return r;
      }));
      const ok = results.some((r) => r.ok);
      const permanent = !ok && results.every((r) => r.gone || r.permanent);
      await db.rpc("push_mark", { p_ids: b.ids, p_ok: ok, p_error: ok ? null : results.map((r) => r.error).join("; ").slice(0, 500), p_permanent: permanent });
      ok ? sent++ : failed++;
    }
  }
  return Response.json({ sent, failed });
});
