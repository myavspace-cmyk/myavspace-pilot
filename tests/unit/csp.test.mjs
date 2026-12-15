// Content security policy (src/lib/csp.ts, src/proxy.ts, /api/csp-report). Pure checks; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCsp, cspMode, cspHeaderName, summarizeCspReports, redactPath, parseMediaHosts, mediaUrlAllowed, createReportLimiter, clean, OAUTH_ORIGINS } from "../../src/lib/csp.ts";

const dir = (p, k) => p.split("; ").find((d) => d.startsWith(k + " "));
const SB = "https://proj.supabase.co";

test("ships off: only 'report-only' or 'enforce' turn it on", () => {
  for (const v of [undefined, "", "on", "true", "REPORT-ONLY", "enforced"]) assert.equal(cspMode(v), "off", String(v));
  assert.equal(cspHeaderName("off"), null); assert.equal(cspHeaderName("report-only"), "Content-Security-Policy-Report-Only"); assert.equal(cspHeaderName("enforce"), "Content-Security-Policy");
});
test("scripts: nonce + strict-dynamic, no unsafe-inline; unsafe-eval only in development; nonce matches Next.js's pattern", () => {
  const nonce = btoa(crypto.randomUUID());
  assert.match(nonce, /^[A-Za-z0-9+/_-]+={0,2}$/, "Next 16 CSP_NONCE_SOURCE_REGEX");
  const p = buildCsp(nonce, { supabaseUrl: SB });
  assert.equal(dir(p, "script-src"), `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
  assert.match(dir(buildCsp("n", { dev: true }), "script-src"), /'unsafe-eval'/);
});
test("images and media: no blanket https: only self, data/blob, the Supabase project and approved hosts", () => {
  const p = buildCsp("n", { supabaseUrl: SB });
  assert.equal(dir(p, "img-src"), `img-src 'self' data: blob: ${SB}`); assert.equal(dir(p, "media-src"), `media-src 'self' blob: ${SB}`);
  assert.doesNotMatch(p, /(^|\s)https:(\s|;|$)/, "no scheme-wide https: source anywhere");
  const q = buildCsp("n", { supabaseUrl: SB, mediaHosts: ["https://cdn.adpartner.com"] });
  assert.equal(dir(q, "img-src"), `img-src 'self' data: blob: ${SB} https://cdn.adpartner.com`);
});
test("approved media hosts: exact https origins only (no http, wildcards, paths, credentials)", () => {
  assert.deepEqual(parseMediaHosts(" https://cdn.a.com, http://b.com, https://*.c.com, https://d.com/path, https://u:p@e.com, nonsense, https://cdn.a.com/ "), ["https://cdn.a.com"]);
  assert.deepEqual(parseMediaHosts(undefined), []);
});
test("ad creatives: allowed only from storage or approved hosts (enforced only while the policy is on)", () => {
  const o = { supabaseUrl: SB, mediaHosts: ["https://cdn.adpartner.com"] };
  assert.ok(mediaUrlAllowed(`${SB}/storage/v1/object/public/ad-creatives/x.png`, o)); assert.ok(mediaUrlAllowed("https://cdn.adpartner.com/a.jpg", o));
  assert.ok(mediaUrlAllowed("", o), "empty field is fine");
  assert.ok(!mediaUrlAllowed("https://elsewhere.com/a.jpg", o)); assert.ok(!mediaUrlAllowed("not a url", o));
  const a = readFileSync("src/app/admin/ads/actions.ts", "utf8");
  assert.match(a, /if \(cspMode\(\) !== "off"\) \{/); assert.match(a, /\[p\.logo_url, p\.image_url, p\.mobile_image_url, p\.video_url\]\.find\(\(u\) => !mediaUrlAllowed\(u, opts\)\)/);
});
test("forms: self, Supabase and the offered sign-in providers (Chrome checks redirects after a form post)", () => {
  assert.equal(dir(buildCsp("n", { supabaseUrl: SB }), "form-action"), `form-action 'self' ${SB} ${OAUTH_ORIGINS.join(" ")}`);
  const providers = readFileSync("src/lib/auth-providers.ts", "utf8");
  for (const id of ["google", "apple", "azure"]) assert.match(providers, new RegExp(`id: "${id}"`), `provider list changed: update OAUTH_ORIGINS for ${id}`);
});
test("locked-down defaults; only the origins the app uses", () => {
  const p = buildCsp("n", { supabaseUrl: `${SB}/x` });
  for (const d of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "default-src 'self'", "report-uri /api/csp-report"]) assert.ok(p.includes(d), d);
  assert.equal(dir(p, "connect-src"), `connect-src 'self' ${SB} wss://proj.supabase.co`);
  assert.equal(dir(p, "frame-src"), "frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
});
test("paths: ids, tokens, emails, long numbers and profile slugs are redacted", () => {
  assert.equal(redactPath("/events/3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f/money"), "/events/:id/money");
  assert.equal(redactPath("/p/jordan-reyes"), "/p/:slug"); assert.equal(redactPath("/pro/jordan-reyes/edit"), "/pro/:slug/edit");
  assert.equal(redactPath("/mavs-admin/accept/ab12CD34ef56GH78ij90"), "/mavs-admin/accept/:token"); assert.equal(redactPath("/mavs-admin/accept/short"), "/mavs-admin/accept/:slug");
  assert.equal(redactPath("/x/aB3dE6gH9jK2mN5pQ8sT"), "/x/:token"); assert.equal(redactPath("/invoices/12345"), "/invoices/:n");
  assert.equal(redactPath("/u/pat%40example.com"), "/u/:email"); assert.equal(redactPath("/a/<script>"), "/a/:x");
  assert.equal(redactPath("/schedule"), "/schedule"); assert.equal(redactPath("/"), "/");
});
test("reports keep no query, fragment, sample, identifier or control character", () => {
  const legacy = { "csp-report": { "document-uri": "https://app.test/events/3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f?code=SECRET#frag",
    "effective-directive": "script-src-elem\n[csp] FAKE", "blocked-uri": "https://evil.test/x.js?token=SECRET", "script-sample": "alert('SECRET')", disposition: "report" } };
  const [s] = summarizeCspReports(legacy);
  assert.deepEqual(s, { directive: "script-src-elem", blocked: "https://evil.test", page: "https://app.test/events/:id", disposition: "report" });
  assert.doesNotMatch(JSON.stringify(summarizeCspReports(legacy)), /SECRET|frag|3f2b8c1e|\n|FAKE/);
  assert.equal(summarizeCspReports([{ body: { effectiveDirective: "img-src", blockedURL: "inline", documentURL: "/x", disposition: "weird\r\n" } }])[0].disposition, "report");
  assert.equal(clean("a\u0000b\u001b[31mc d", 50), "ab[31mcd");
  assert.equal(summarizeCspReports(Array.from({ length: 50 }, () => ({ body: { effectiveDirective: "img-src" } }))).length, 20);
});
test("rate limits: per client and overall per minute; window resets; duplicates folded; drops counted", () => {
  const l = createReportLimiter({ perClient: 3, global: 5, windowMs: 1000, dedupeMs: 5000 });
  assert.deepEqual([1, 2, 3, 4].map(() => l.allow("a", 0)), [true, true, true, false]);
  assert.deepEqual([l.allow("b", 1), l.allow("b", 2), l.allow("c", 3)], [true, true, false], "global cap 5");
  assert.equal(l.takeDropped(), 2); assert.equal(l.takeDropped(), 0);
  assert.equal(l.allow("a", 1000), true, "new window");
  assert.equal(l.fresh("k", 0), true); assert.equal(l.fresh("k", 4999), false); assert.equal(l.fresh("k", 5000), true);
});
test("endpoint: off -> ignored; content-type; Content-Length and streaming cap (413); rate limited; JSON log lines; nothing stored", () => {
  const r = readFileSync("src/app/api/csp-report/route.ts", "utf8");
  assert.match(r, /if \(cspMode\(\) === "off"\) return ok\(\);/); assert.match(r, /const MAX = 16 \* 1024;/);
  assert.match(r, /if \(len > MAX\) return null;/); assert.match(r, /if \(size > MAX\) \{ await reader\.cancel\(\); return null; \}/);
  assert.match(r, /if \(!limiter\.allow\(client\)\)/); assert.match(r, /console\.warn\(JSON\.stringify\(\{ csp: "violation", \.\.\.s \}\)\)/);
  assert.doesNotMatch(r, /console\.\w+\((text|req|ip)\b|insert|rpc\(|from\(/); assert.doesNotMatch(r, /export async function (GET|PUT|DELETE)/);
});
test("proxy: nonce per request on the request (Next nonces its scripts) and the response; nothing when off", () => {
  const s = readFileSync("src/proxy.ts", "utf8");
  assert.match(s, /buildCsp\(btoa\(crypto\.randomUUID\(\)\)/); assert.match(s, /mediaHosts: parseMediaHosts\(\)/);
  assert.match(s, /if \(csp && policy\) response\.headers\.set\(csp, policy\);/);
  assert.equal((s.match(/NextResponse\.next\(\{ request \}\)/g) ?? []).length, 1);
});
