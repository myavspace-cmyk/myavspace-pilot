// Content security policy. Ships OFF: MAVS_CSP selects "off" (default), "report-only" (browsers report violations but
// block nothing) or "enforce". Changing it is a deployment configuration change that needs owner approval.
// Scripts: per-request nonce + strict-dynamic (Next.js adds the nonce to its own scripts). Styles: 'unsafe-inline' is
// required because the app uses React style attributes, which can't carry a nonce.
export type CspMode = "off" | "report-only" | "enforce";
export function cspMode(v = process.env.MAVS_CSP): CspMode {
  return v === "report-only" || v === "enforce" ? v : "off";
}
export const CSP_REPORT_PATH = "/api/csp-report";

function origin(u: string | undefined): string | null {
  try { return u ? new URL(u).origin : null; } catch { return null; }
}
export function buildCsp(nonce: string, opts: { supabaseUrl?: string; dev?: boolean } = {}): string {
  const sb = origin(opts.supabaseUrl);
  const sbWs = sb ? sb.replace(/^https:/, "wss:") : null;
  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
    "img-src": ["'self'", "data:", "blob:", "https:"],          // ad creatives and logos are advertiser https URLs
    "media-src": ["'self'", "blob:", "https:"],
    "connect-src": ["'self'", ...(sb ? [sb] : []), ...(sbWs ? [sbWs] : [])],
    "frame-src": ["https://www.youtube-nocookie.com", "https://player.vimeo.com"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "report-uri": [CSP_REPORT_PATH],
  };
  return Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}
export function cspHeaderName(mode: CspMode): string | null {
  return mode === "enforce" ? "Content-Security-Policy" : mode === "report-only" ? "Content-Security-Policy-Report-Only" : null;
}

// Violation reports: keep only what helps fix the policy. Never keep query strings or fragments (sign-in codes and
// tokens can appear in URLs), sample text, or anything else from the page.
export type CspSummary = { directive: string; blocked: string; page: string; disposition: string };
const pathOnly = (u: unknown) => { try { const x = new URL(String(u), "https://x.invalid"); return x.origin === "https://x.invalid" ? x.pathname : x.origin + x.pathname; } catch { return ""; } };
const blockedOf = (u: unknown) => { const s = String(u ?? ""); if (/^(inline|eval|wasm-eval|data|blob|self)$/.test(s)) return s; try { return new URL(s).origin; } catch { return s ? "other" : ""; } };
export function summarizeCspReports(body: unknown): CspSummary[] {
  const list = Array.isArray(body) ? body.map((r) => (r as { body?: unknown })?.body ?? r) : [((body as { "csp-report"?: unknown })?.["csp-report"]) ?? body];
  return list.slice(0, 20).filter((r): r is Record<string, unknown> => !!r && typeof r === "object").map((r) => ({
    directive: String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "").split(" ")[0].slice(0, 40),
    blocked: blockedOf(r["blocked-uri"] ?? r.blockedURL).slice(0, 120),
    page: pathOnly(r["document-uri"] ?? r.documentURL).slice(0, 200),
    disposition: String(r.disposition ?? "report").slice(0, 10),
  })).filter((x) => x.directive);
}
