// Floor plans (ships off): file-type sniffing used by the verifier, client checks and messages, the REAL FloorPlans
// section with a fake client, and the per-view signed-URL route (flag, row access, 120 s, no-store).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sniffPlan, planBytesOk } from "../../supabase/functions/_shared/sniff.ts";
import { planFileError, planError, SIGNED_URL_SECONDS } from "../../src/lib/floor-plans.ts";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const b = (...x) => new Uint8Array([...x, ...Array(16).fill(0)].slice(0, Math.max(x.length, 16)));
const PDF = b(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31), PNG = b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), JPG = b(0xff, 0xd8, 0xff, 0xe0);
const WEBP = b(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50), HTML = new TextEncoder().encode("<!doctype html><script>");
test("sniff: each allowed type recognised; mismatches rejected", () => {
  assert.equal(sniffPlan(PDF), "application/pdf"); assert.equal(sniffPlan(PNG), "image/png"); assert.equal(sniffPlan(JPG), "image/jpeg"); assert.equal(sniffPlan(WEBP), "image/webp");
  assert.equal(planBytesOk(PNG, "application/pdf"), false, "PNG renamed .pdf");
  assert.equal(planBytesOk(HTML, "image/png"), false, "HTML sent as image/png");
  assert.equal(planBytesOk(PDF, "image/jpeg"), false, "PDF claiming JPEG");
  assert.equal(sniffPlan(new Uint8Array([0x25, 0x50])), null, "truncated");
  assert.equal(sniffPlan(b(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45)), null, "RIFF but not WebP");
});
test("client checks and messages", () => {
  assert.equal(planFileError(null, "x"), "Choose a file.");
  assert.match(planFileError({ type: "text/html", size: 5 }, "x"), /PDF, PNG/);
  assert.match(planFileError({ type: "application/pdf", size: 26214401 }, "x"), /25 MB/);
  assert.match(planFileError({ type: "application/pdf", size: 5 }, "  "), /name/);
  assert.equal(planFileError({ type: "image/webp", size: 5 }, "Main"), null);
  assert.match(planError("Floor plans are off"), /switched off/); assert.match(planError("The stored file changed after verification"), /Upload it again/);
  assert.equal(SIGNED_URL_SECONDS, 120);
});

let render, FP, GET, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: FP } = await import("../../src/app/events/[id]/FloorPlans.tsx"));
  ({ GET } = await import("../../src/app/events/[id]/plans/[plan]/route.ts"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/Next not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;
const ok = (d) => ({ data: d, error: null }); const bad = { data: null, error: { message: "x" } };
const E = "00000000-0000-0000-0000-0000000000e1", P1 = "00000000-0000-0000-0000-0000000000b1";
const ROOMS = [{ id: "r1", name: "Ballroom A" }, { id: "r2", name: "Breakout B" }];
const PLANS = [{ id: P1, room_id: "r1", title: "Ballroom final", version: 2, status: "published", is_current: true, published_at: "2026-12-10T15:00:00Z", mime: "application/pdf" },
  { id: "p0", room_id: "r1", title: "Ballroom draft", version: 1, status: "superseded", is_current: false, published_at: "2026-12-01T15:00:00Z", mime: "image/png" }];
const PINS = [{ plan_id: P1, x: 0.5, y: 0.25, label: "FOH", kind: "foh" }, { plan_id: P1, x: 0.1, y: 0.9, label: "Dock 4", kind: "dock" }];
async function fp(rpc = {}, tables = {}, props = {}) {
  const sb = fakeSupabase({ tables: { event_rooms: ok(ROOMS), room_plans: ok(PLANS), room_plan_pins: ok(PINS), ...tables }, rpc: { feature_on: ok(true), plan_can_edit: ok(true), ...rpc } });
  const el = await FP({ sb, eventId: E, ...props });
  return { h: el ? render(el) : "", sb };
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
test("FloorPlans: hidden when the flag is off or its check fails", { skip }, async () => {
  assert.equal((await fp({ feature_on: ok(false) })).h, ""); assert.equal((await fp({ feature_on: bad })).h, "");
});
test("FloorPlans: current plan, pins as text, earlier versions, per-view links, editor upload", { skip }, async () => {
  const { h, sb } = await fp(); const t = text(h);
  assert.match(t, /Open Ballroom final/); assert.match(t, /Version 2/); assert.match(h, new RegExp(`href="/events/${E}/plans/${P1}"`));
  assert.match(t, /FOH \(Front of house\), 50% across, 25% down/); assert.match(t, /Dock 4 \(Loading dock\)/);
  assert.match(t, /Earlier versions \(1\)/); assert.match(t, /No floor plan for this room yet/);
  assert.equal((h.match(/data-testid="fp-upload"/g) ?? []).length, 2); assert.doesNotMatch(h, /signed\.test/, "no signed URLs in the page");
  assert.ok(sb.calls.some((c) => c[0] === "room_plans" && c[1] === "in" && c[3].join() === "published,superseded"), "only published/superseded listed");
});
test("FloorPlans: viewers get no upload; compact (Day-of) shows only rooms with a plan; load error", { skip }, async () => {
  assert.doesNotMatch((await fp({ plan_can_edit: ok(false) })).h, /fp-upload/);
  const c = await fp({}, {}, { compact: true }); const t = text(c.h);
  assert.equal((c.h.match(/data-testid="fp-room"/g) ?? []).length, 1); assert.doesNotMatch(t, /Earlier versions|Upload a plan/);
  assert.equal((await fp({}, { room_plans: ok([]) }, { compact: true })).h, "", "Day-of hides the section with no plans");
  assert.match(text((await fp({}, { room_plans: bad })).h), /Couldn't load floor plans/);
});

async function get(rpc = {}, tables = {}, storage = {}, plan = P1) {
  globalThis.__TEST_SESSION__ = { supabase: fakeSupabase({ tables: { room_plans: ok({ storage_path: `${E}/r1/${P1}.pdf`, event_id: E, status: "published" }), ...tables }, rpc: { feature_on: ok(true), ...rpc }, storage }) };
  const res = await GET(new Request("http://x/"), { params: Promise.resolve({ id: E, plan }) });
  return { res, calls: globalThis.__TEST_SESSION__.supabase.calls };
}
test("plan route: fresh 120 s signed URL per view, no-store; 404 when off, missing, pending or not signable", { skip }, async () => {
  const { res, calls } = await get();
  assert.equal(res.status, 303); assert.match(res.headers.get("location"), /signed\.test\/room-plans\//); assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(calls.some((c) => c[0] === "storage" && c[2] === "createSignedUrl" && c[4] === 120));
  assert.equal((await get({ feature_on: ok(false) })).res.status, 404);
  assert.equal((await get({ feature_on: bad })).res.status, 404);
  assert.equal((await get({}, { room_plans: ok(null) })).res.status, 404);
  assert.equal((await get({}, { room_plans: ok({ storage_path: "x", status: "pending" }) })).res.status, 404);
  assert.equal((await get({}, {}, { createSignedUrl: bad })).res.status, 404);
  assert.equal((await get({}, {}, {}, "not-a-uuid")).res.status, 404);
});
