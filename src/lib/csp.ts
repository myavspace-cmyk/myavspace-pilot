// Content security policy. Ships OFF: MAVS_CSP selects "off" (default), "report-only" (browsers report violations but
// block nothing) or "enforce". Changing it is a deployment configuration change that needs owner approval.
// Scripts: per-request nonce + strict-dynamic (Next.js 16 reads the nonce from either CSP request header and adds it
// to its own scripts). Styles: 'unsafe-inline' is required because React style attributes can't carry a nonce.
export type CspMode = "off" | "report-only" | "enforce";
export function cspMode(v = process.env.MAVS_CSP): CspMode {
  return v === "report-only" || v === "enforce" ? v : "off";
}
export const CSP_REPORT_PATH = "/api/csp-report";

// Sign-in providers the app offers (src/lib/auth-providers.ts). A form sign-in posts to the app, which redirects to
// Supabase and then the provider; Chrome checks every redirect hop of a form submission against form-action.
export const OAUTH_ORIGINS = ["https://accounts.google.com", "https://appleid.apple.com", "https://login.microsoftonline.com", "https://login.live.com"];

function origin(u: string | undefined): string | null {
  try { return u ? new URL(u).origin : null; } catch { return null; }
}
/** Extra image/media origins (MAVS_CSP_MEDIA_HOSTS): exact https origins only. No wildcards, paths or http. */
export function parseMediaHosts(v = process.env.MAVS_CSP_MEDIA_HOSTS): string[] {
  const out: string[] = [];
  for (const raw of (v ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    try { const u = new URL(raw); if (u.protocol === "https:" && !u.hostname.includes("*") && (u.pathname === "/" || u.pathname === "") && !u.search && !u.hash && !u.username)
      { if (!out.includes(u.origin)) out.push(u.origin); } } catch { /* ignored */ }
  }
  return out;
}
/** Would an image or video at this URL load under the policy? (Used to stop new ad creatives that would be blocked.) */
export function mediaUrlAllowed(url: string, opts: { supabaseUrl?: string; mediaHosts?: string[] } = {}): boolean {
  if (!url) return true;
  try { const o = new URL(url).origin; return o === origin(opts.supabaseUrl) || (opts.mediaHosts ?? []).includes(o); } catch { return false; }
}

export function buildCsp(nonce: string, opts: { supabaseUrl?: string; dev?: boolean; mediaHosts?: string[] } = {}): string {
  const sb = origin(opts.supabaseUrl);
  const sbWs = sb ? sb.replace(/^https:/, "wss:") : null;
  const media = [...(sb ? [sb] : []), ...(opts.mediaHosts ?? [])];
  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
    // Images and media: the app, the Supabase project (uploads, signed and public storage URLs) and approved hosts only.
    "img-src": ["'self'", "data:", "blob:", ...media],
    "media-src": ["'self'", "blob:", ...media],
    "connect-src": ["'self'", ...(sb ? [sb] : []), ...(sbWs ? [sbWs] : [])],
    "frame-src": ["https://www.youtube-nocookie.com", "https://player.vimeo.com"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", ...(sb ? [sb] : []), ...OAUTH_ORIGINS],
    "report-uri": [CSP_REPORT_PATH],
  };
  return Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}
export function cspHeaderName(mode: CspMode): string | null {
  return mode === "enforce" ? "Content-Security-Policy" : mode === "report-only" ? "Content-Security-Policy-Report-Only" : null;
}

// ---- Violation reports -----------------------------------------------------------------------------------------
// Keep only what helps fix the policy. Never keep query strings, fragments, samples, identifiers in paths (ids,
// tokens, emails, profile slugs) or control characters (log injection).
const CTRL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]", "g");
export const clean = (s: unknown, max: number) => String(s ?? "").replace(CTRL, "").slice(0, max);
const SLUG_ROUTES = new Set(["p", "pro", "accept", "invite", "reset", "verify", "unsubscribe"]);
export function redactPath(path: string): string {
  const segs = path.split("/").map((seg, i, all) => {
    let s = seg; try { s = decodeURIComponent(seg); } catch { /* keep raw */ }
    if (!s) return seg;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return ":id";
    if (/@/.test(s)) return ":email";
    if (/^\d{3,}$/.test(s)) return ":n";
    if (s.length >= 16 && /\d/.test(s) && /^[A-Za-z0-9_\-.=+~]+$/.test(s)) return ":token";
    if (i > 0 && SLUG_ROUTES.has(all[i - 1])) return ":slug";
    return /^[a-z0-9-]{1,40}$/i.test(s) ? s : ":x";
  });
  return segs.join("/");
}
function pageOf(u: unknown): string {
  try { const x = new URL(String(u), "https://x.invalid"); return (x.origin === "https://x.invalid" ? "" : x.origin) + redactPath(x.pathname); } catch { return ""; }
}
function blockedOf(u: unknown): string {
  const s = String(u ?? ""); if (/^(inline|eval|wasm-eval|data|blob|self|trusted-types-policy|trusted-types-sink)$/.test(s)) return s;
  try { return new URL(s).origin; } catch { return s ? "other" : ""; }
}
export type CspSummary = { directive: string; blocked: string; page: string; disposition: string };
export function summarizeCspReports(body: unknown): CspSummary[] {
  const list = Array.isArray(body) ? body.map((r) => (r as { body?: unknown })?.body ?? r) : [((body as { "csp-report"?: unknown })?.["csp-report"]) ?? body];
  return list.slice(0, 20).filter((r): r is Record<string, unknown> => !!r && typeof r === "object").map((r) => ({
    // Split on any whitespace (including injected newlines) before cleaning, then keep only directive characters.
    directive: clean(String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "").trim().split(/\s/)[0], 40).replace(/[^a-z-]/g, ""),
    blocked: clean(blockedOf(r["blocked-uri"] ?? r.blockedURL), 120),
    page: clean(pageOf(r["document-uri"] ?? r.documentURL), 200),
    disposition: (String(r.disposition ?? "report") === "enforce" ? "enforce" : "report"),
  })).filter((x) => x.directive);
}

// Per-instance limits for the public report endpoint: per client and overall, per minute, plus duplicate folding.
// Instances are independent (serverless), so these bound log volume per instance; they are not a security boundary.
export function createReportLimiter({ perClient = 10, global = 300, windowMs = 60_000, dedupeMs = 600_000 } = {}) {
  let start = 0, total = 0, dropped = 0; const per = new Map<string, number>(); const seen = new Map<string, number>();
  const roll = (now: number) => { if (now - start >= windowMs) { start = now; total = 0; per.clear(); } };
  return {
    allow(client: string, now = Date.now()): boolean {
      roll(now);
      const c = per.get(client) ?? 0;
      if (c >= perClient || total >= global) { dropped++; return false; }
      per.set(client, c + 1); total++; return true;
    },
    /** True the first time a summary is seen in the dedupe window. */
    fresh(key: string, now = Date.now()): boolean {
      const t = seen.get(key); if (t !== undefined && now - t < dedupeMs) return false;
      if (seen.size > 1000) seen.clear(); seen.set(key, now); return true;
    },
    takeDropped(): number { const d = dropped; dropped = 0; return d; },
  };
}
