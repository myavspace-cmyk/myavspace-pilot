// Integration tests against a THROWAWAY local Supabase stack (see .github/workflow-drafts/supabase-integration.yml).
// Real migrations, PostgREST grants, Storage API policies and Edge Function auth. Never the pilot: the stack URL must be
// local. Skipped entirely when the local stack variables are absent.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";

const URL_ = process.env.INT_API_URL, ANON = process.env.INT_ANON_KEY, SERVICE = process.env.INT_SERVICE_KEY;
const skip = !URL_ || !ANON || !SERVICE ? "local Supabase stack not running" : false;
if (URL_ && !/^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(URL_)) throw new Error("Refusing to run against a non-local Supabase URL");

let createClient, admin, prod, crew, outsider, anon;
const ids = { prodOrg: randomUUID(), planOrg: randomUUID(), event: randomUUID(), req: randomUUID() };
const PDF = new TextEncoder().encode("%PDF-1.4\n% test plan\n");
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

async function user(tag) {
  const email = `${tag}-${randomUUID()}@int.test`, password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
  return { c, id: data.user.id };
}
const must = (r, m) => { if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.data; };
const flag = async (key, status) => must(await admin.from("feature_flags").update({ status, allow_users: [] }).eq("key", key), `flag ${key}`);

before(async () => {
  if (skip) return;
  ({ createClient } = await import("@supabase/supabase-js"));
  admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  anon = createClient(URL_, ANON, { auth: { persistSession: false } });
  [prod, crew, outsider] = await Promise.all([user("prod"), user("crew"), user("out")]);
  must(await admin.from("orgs").insert([{ id: ids.prodOrg, name: "Int Production", kind: "production" }, { id: ids.planOrg, name: "Int Planner", kind: "planner" }]), "orgs");
  must(await admin.from("memberships").insert([{ org_id: ids.prodOrg, user_id: prod.id, role: "admin" }]), "memberships");
  const day = new Date(Date.now() + 86400e3).toISOString().slice(0, 10);
  must(await admin.from("events").insert({ id: ids.event, name: "Int Show", start_date: day, end_date: day, planner_org: ids.planOrg, production_org: ids.prodOrg }), "event");
  await flag("ros", "on"); await flag("floor_plans", "on");
  ids.room = must(await prod.c.rpc("ros_room_save", { p_event: ids.event, p_room: null, p_name: "Ballroom A", p_floor: null, p_capacity: null, p_notes: null }), "room");
  must(await admin.from("staffing_requests").insert({ id: ids.req, event_id: ids.event, position: "A1", work_date: day, call_time: "08:00", labor_org: ids.prodOrg, room_id: ids.room }), "request");
  must(await admin.from("offers").insert({ request_id: ids.req, event_id: ids.event, freelancer_id: crew.id, status: "confirmed" }), "offer");
});

const reserve = async (c, mime, bytes, title = "Plan") => c.rpc("room_plan_reserve", { p_event: ids.event, p_room: ids.room, p_title: title, p_mime: mime, p_bytes: bytes });
const row = (r) => (Array.isArray(r.data) ? r.data[0] : r.data);

test("grants: no direct table writes; timezone trigger holds through the real API; internal helpers not callable", { skip }, async () => {
  assert.ok((await prod.c.from("event_rooms").insert({ event_id: ids.event, name: "Direct" })).error, "direct room insert");
  assert.ok((await prod.c.from("room_plans").update({ status: "verified" }).eq("event_id", ids.event)).error ||
    (await admin.from("room_plans").select("id").eq("status", "verified").eq("event_id", ids.event)).data.length === 0, "direct plan status update");
  const tz = await prod.c.from("events").update({ timezone: "Europe/London" }).eq("id", ids.event).select("timezone");
  assert.ok(tz.error || (tz.data ?? []).length === 0, "client timezone write refused (trigger or RLS)");
  assert.ok((await prod.c.rpc("ros_event_tz_internal", { p_event: ids.event })).error, "internal tz helper");
  assert.equal((await outsider.c.rpc("ros_event_tz", { p_event: ids.event })).data, null, "outsider gets no time zone");
  assert.ok((await anon.rpc("room_plan_reserve", { p_event: ids.event, p_room: ids.room, p_title: "x", p_mime: "application/pdf", p_bytes: 10 })).error, "anon reserve");
  assert.ok((await prod.c.rpc("room_plan_mark_verified", { p_plan: randomUUID(), p_actor: prod.id, p_object: randomUUID(), p_etag: "e", p_bytes: 1 })).error, "verifier RPC not user-callable");
});

test("floor plan: reserve -> upload -> verify (Edge Function, caller token) -> publish -> signed URL by role", { skip }, async () => {
  const r = row(await reserve(prod.c, "application/pdf", PDF.length)); assert.ok(r?.path);
  const st = prod.c.storage.from("room-plans");
  assert.equal((await st.upload(r.path, PDF, { contentType: "application/pdf", upsert: false })).error, null, "upload to reserved path");
  assert.ok((await st.upload(r.path, PDF, { contentType: "application/pdf", upsert: false })).error, "second upload refused");
  assert.ok((await st.upload(r.path, PDF, { contentType: "application/pdf", upsert: true })).error, "upsert/overwrite refused");
  assert.ok((await outsider.c.storage.from("room-plans").upload(r.path.replace(/[^/]+$/, `${randomUUID()}.pdf`), PDF, { contentType: "application/pdf" })).error, "unreserved path refused");
  // verifier auth: no token, someone else's token, then the uploader
  const noAuth = await fetch(`${URL_}/functions/v1/plans-verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan: r.plan_id }) });
  assert.equal(noAuth.status, 401, "verifier needs a signed-in caller");
  assert.ok((await crew.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } })).error, "another user's token can't verify");
  const v = await prod.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } });
  assert.equal(v.error, null); assert.equal(v.data?.ok, true);
  const p = await prod.c.rpc("room_plan_publish", { p_plan: r.plan_id }); assert.equal(p.error, null); assert.equal(p.data, 1);
  const crewUrl = await crew.c.storage.from("room-plans").createSignedUrl(r.path, 120);
  assert.equal(crewUrl.error, null, "crew in the room can open it");
  const body = new Uint8Array(await (await fetch(crewUrl.data.signedUrl)).arrayBuffer());
  assert.deepEqual([...body.slice(0, 5)], [...PDF.slice(0, 5)]);
  assert.ok((await outsider.c.storage.from("room-plans").createSignedUrl(r.path, 120)).error, "outsider can't sign");
  await flag("floor_plans", "off");
  assert.ok((await crew.c.storage.from("room-plans").createSignedUrl(r.path, 120)).error, "flag off: no signed URL");
  assert.ok((await reserve(prod.c, "application/pdf", 10)).error, "flag off: no reservation");
  await flag("floor_plans", "on");
});

test("floor plan: content that doesn't match its declared type is rejected and the object removed", { skip }, async () => {
  const r = row(await reserve(prod.c, "image/png", HTML.length, "Disguised"));
  assert.equal((await prod.c.storage.from("room-plans").upload(r.path, HTML, { contentType: "image/png" })).error, null);
  const v = await prod.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } });
  assert.ok(v.error, "verifier refuses HTML sent as PNG");
  const rowNow = must(await admin.from("room_plans").select("status").eq("id", r.plan_id).single(), "row");
  assert.equal(rowNow.status, "rejected");
  const left = await admin.storage.from("room-plans").list(r.path.split("/").slice(0, 2).join("/"));
  assert.ok(!(left.data ?? []).some((o) => r.path.endsWith(o.name)), "object deleted");
  assert.ok((await prod.c.rpc("room_plan_publish", { p_plan: r.plan_id })).error, "rejected plan can't publish");
});
