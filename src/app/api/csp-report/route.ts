import { createHash } from "node:crypto";
import { summarizeCspReports, cspMode, createReportLimiter } from "@/lib/csp";

// Receives browser CSP violation reports (report-only or enforce mode). Logs one sanitized JSON line per distinct
// violation; stores nothing. Unauthenticated by necessity (sign-in pages report too), so:
//   - off unless MAVS_CSP is on; POST only; content-type checked;
//   - body capped at 16 KB while streaming (a larger Content-Length is refused before reading);
//   - per-client and overall rate limits per minute, duplicate folding, dropped counts logged at most once a minute;
//   - log lines are JSON with control characters removed (no log injection); clients are never logged.
const MAX = 16 * 1024;
const limiter = createReportLimiter();
let lastDropLog = 0;
const ok = () => new Response(null, { status: 204 });

async function readCapped(req: Request): Promise<string | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX) return null;
  if (!req.body) return "";
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.byteLength; if (size > MAX) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function POST(req: Request) {
  if (cspMode() === "off") return ok();
  if (!/application\/(csp-report|reports\+json|json)/.test(req.headers.get("content-type") ?? "")) return ok();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const client = createHash("sha256").update(ip).digest("hex").slice(0, 16);
  if (!limiter.allow(client)) {
    const now = Date.now();
    if (now - lastDropLog > 60_000) { lastDropLog = now; console.warn(JSON.stringify({ csp: "rate-limited", dropped: limiter.takeDropped() })); }
    return ok();
  }
  const text = await readCapped(req);
  if (text === null) return new Response(null, { status: 413 });
  let parsed: unknown; try { parsed = JSON.parse(text); } catch { return ok(); }
  for (const s of summarizeCspReports(parsed)) {
    const key = `${s.disposition}|${s.directive}|${s.blocked}|${s.page}`;
    if (limiter.fresh(key)) console.warn(JSON.stringify({ csp: "violation", ...s }));
  }
  return ok();
}
