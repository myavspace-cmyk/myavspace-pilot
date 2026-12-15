// Content security policy (src/lib/csp.ts, src/proxy.ts, /api/csp-report). Pure checks; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCsp, cspMode, cspHeaderName, summarizeCspReports } from "../../src/lib/csp.ts";

const dir = (p, k) => p.split("; ").find((d) => d.startsWith(k + " "));

test("ships off: only 'report-only' or 'enforce' turn it on; anything else is off", () => {
  for (const v of [undefined, "", "on", "true", "REPORT-ONLY", "enforced"]) assert.equal(cspMode(v), "off", String(v));
  assert.equal(cspMode("report-only"), "report-only"); assert.equal(cspMode("enforce"), "enforce");
  assert.equal(cspHeaderName("off"), null);
  assert.equal(cspHeaderName("report-only"), "Content-Security-Policy-Report-Only");
  assert.equal(cspHeaderName("enforce"), "Content-Security-Policy");
});
test("scripts: nonce + strict-dynamic, no unsafe-inline; unsafe-eval only in development", () => {
  const p = buildCsp("abc123", { supabaseUrl: "https://proj.supabase.co" });
  assert.equal(dir(p, "script-src"), "script-src 'self' 'nonce-abc123' 'strict-dynamic'");
  assert.doesNotMatch(dir(p, "script-src"), /unsafe/);
  assert.match(dir(buildCsp("n", { dev: true }), "script-src"), /'unsafe-eval'/);
});
test("locked-down defaults: no plugins, no framing, base and forms same-origin, reports to our endpoint", () => {
  const p = buildCsp("n");
  for (const d of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "default-src 'self'", "report-uri /api/csp-report"]) assert.ok(p.includes(d), d);
});
test("only the origins the app actually uses: fonts, video embeds, Supabase (https + wss)", () => {
  const p = buildCsp("n", { supabaseUrl: "https://proj.supabase.co/some/path" });
  assert.equal(dir(p, "connect-src"), "connect-src 'self' https://proj.supabase.co wss://proj.supabase.co");
  assert.equal(dir(p, "frame-src"), "frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
  assert.match(dir(p, "font-src"), /https:\/\/fonts\.gstatic\.com/); assert.match(dir(p, "style-src"), /https:\/\/fonts\.googleapis\.com/);
  assert.equal(dir(buildCsp("n", { supabaseUrl: "not a url" }), "connect-src"), "connect-src 'self'");
});
test("reports are reduced to directive, blocked origin, page path and disposition: no query strings, fragments or samples", () => {
  const legacy = { "csp-report": { "document-uri": "https://app.test/auth/callback?code=SECRET#frag", "effective-directive": "script-src-elem",
    "blocked-uri": "https://evil.test/x.js?token=SECRET", "script-sample": "alert('SECRET')", disposition: "report" } };
  const [s] = summarizeCspReports(legacy);
  assert.deepEqual(s, { directive: "script-src-elem", blocked: "https://evil.test", page: "https://app.test/auth/callback", disposition: "report" });
  assert.doesNotMatch(JSON.stringify(summarizeCspReports(legacy)), /SECRET|frag/);
  const modern = [{ type: "csp-violation", body: { documentURL: "https://app.test/events/1?x=1", effectiveDirective: "img-src", blockedURL: "inline", disposition: "enforce" } }];
  assert.deepEqual(summarizeCspReports(modern), [{ directive: "img-src", blocked: "inline", page: "https://app.test/events/1", disposition: "enforce" }]);
  assert.deepEqual(summarizeCspReports({}), []); assert.deepEqual(summarizeCspReports(null), []);
  assert.equal(summarizeCspReports(Array.from({ length: 50 }, () => modern[0])).length, 20, "capped per request");
});
test("proxy: nonce per request, passed on the request (Next nonces its scripts) and sent on the response; nothing when off", () => {
  const s = readFileSync("src/proxy.ts", "utf8");
  assert.match(s, /const csp = cspHeaderName\(cspMode\(\)\);/);
  assert.match(s, /buildCsp\(btoa\(crypto\.randomUUID\(\)\)/);
  assert.match(s, /if \(!csp \|\| !policy\) return NextResponse\.next\(\{ request \}\);/);
  assert.match(s, /if \(csp && policy\) response\.headers\.set\(csp, policy\);/);
  assert.equal((s.match(/NextResponse\.next\(\{ request \}\)/g) ?? []).length, 1, "every pass-through goes via pass()");
  assert.match(s, /"\/pro\/", CSP_REPORT_PATH\]/, "report endpoint reachable when signed out (sign-in pages report too)");
});
test("report endpoint: off -> ignores; size cap; content-type check; logs summaries only; always 204", () => {
  const r = readFileSync("src/app/api/csp-report/route.ts", "utf8");
  assert.match(r, /if \(cspMode\(\) === "off"\) return new Response\(null, \{ status: 204 \}\);/);
  assert.match(r, /const MAX = 16 \* 1024;/); assert.match(r, /summarizeCspReports\(JSON\.parse\(text\)\)/);
  assert.doesNotMatch(r, /console\.\w+\(text|console\.\w+\(req|insert|rpc\(/);
});
