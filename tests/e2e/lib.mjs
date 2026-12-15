// Shared helpers for the E2E suite. Runs ONLY against a throwaway local Supabase stack and a locally served app:
// every URL must be loopback (tests/integration/local-url.mjs), redirects are refused for API calls, and no pilot or
// production secret is ever read. Credentials are generated per run, kept in memory, and masked in CI logs.
import { randomBytes, randomUUID } from "node:crypto";
import { checkLocalUrl } from "../integration/local-url.mjs";

export const REQUIRED = process.env.E2E_REQUIRED === "1";
const RAW = { api: process.env.INT_API_URL, anon: process.env.INT_ANON_KEY, service: process.env.INT_SERVICE_KEY, app: process.env.E2E_APP_URL };
export const configured = !!(RAW.api && RAW.anon && RAW.service && RAW.app);
if (!configured && REQUIRED) throw new Error("E2E settings are required (INT_API_URL, INT_ANON_KEY, INT_SERVICE_KEY, E2E_APP_URL)");
export const skip = configured ? false : "local stack and app not configured (runs only in the E2E workflow)";
export const API = configured ? checkLocalUrl(RAW.api) : "";
export const APP = configured ? checkLocalUrl(RAW.app) : "";
const noRedirect = (u, o = {}) => fetch(u, { ...o, redirect: "error" });

let sb = null;
async function supa() { if (!sb) sb = (await import("@supabase/supabase-js")).createClient; return sb; }
export async function adminClient() { return (await supa())(API, RAW.service, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noRedirect } }); }
export async function anonClient() { return (await supa())(API, RAW.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noRedirect } }); }

/** One password for this run only: random, never written to disk, masked in GitHub Actions logs. */
export function runPassword() {
  if (!globalThis.__E2E_PW) {
    // The orchestrator (run.mjs) generates it once and passes it to the test processes through the environment only.
    globalThis.__E2E_PW = process.env.E2E_RUN_PASSWORD || randomBytes(24).toString("base64url");
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${globalThis.__E2E_PW}`);
  }
  return globalThis.__E2E_PW;
}
/** Remove anything secret-looking from text before it is logged or saved as an artifact. */
export function redact(s) {
  let out = String(s);
  for (const v of [globalThis.__E2E_PW, RAW.service, RAW.anon]) if (v) out = out.split(v).join("[redacted]");
  return out.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]").replace(/(password|token|apikey|authorization)(["'=:\s]+)[^\s"'&,}]+/gi, "$1$2[redacted]");
}
export const must = (r, label) => { if (r.error) throw new Error(`${label}: ${redact(r.error.message)}`); return r.data; };
export const uid = () => randomUUID();
export const RUN = process.env.E2E_RUN_ID || ((process.env.GITHUB_RUN_ID ?? "local") + "-" + randomBytes(3).toString("hex"));

/** Sign in as a seeded account (API client acting with that person's own permissions). */
export async function as(email) {
  const c = await anonClient();
  must(await c.auth.signInWithPassword({ email, password: runPassword() }), `sign in ${email}`);
  const { data } = await c.auth.getUser(); c.uid = data.user.id; return c;
}

/** The seeded world (ids and emails only, never credentials), written by run.mjs. */
export async function world() {
  const { readFileSync } = await import("node:fs");
  return JSON.parse(readFileSync(process.env.E2E_WORLD, "utf8"));
}

/** Event rows for inserts that work before and after migration stage 1 (events.time_zone, required, no default).
 *  Adds the test zone only when the column exists and the row doesn't set one. Accepts one row or an array. */
let tzColumn;
export async function withTz(client, rows, zone = "America/Chicago") {
  if (tzColumn === undefined) tzColumn = !(await client.from("events").select("time_zone").limit(0)).error;
  const add = ({ _tz, ...r }) => (tzColumn && r.time_zone === undefined ? { ...r, time_zone: _tz ?? zone } : r);   // _tz: per-row hint
  return Array.isArray(rows) ? rows.map(add) : add(rows);
}
