import { summarizeCspReports, cspMode } from "@/lib/csp";

// Receives browser CSP violation reports (report-only or enforce mode). Logs a sanitized summary to the runtime log;
// stores nothing. Unauthenticated by necessity (sign-in pages report too): small bodies only, no echo, always 204.
const MAX = 16 * 1024;
export async function POST(req: Request) {
  if (cspMode() === "off") return new Response(null, { status: 204 });
  const type = req.headers.get("content-type") ?? "";
  if (!/application\/(csp-report|reports\+json|json)/.test(type)) return new Response(null, { status: 204 });
  const text = await req.text();
  if (text.length > MAX) return new Response(null, { status: 204 });
  try { for (const s of summarizeCspReports(JSON.parse(text))) console.warn(`[csp] ${s.disposition} ${s.directive} blocked=${s.blocked} page=${s.page}`); }
  catch { /* malformed: ignore */ }
  return new Response(null, { status: 204 });
}
