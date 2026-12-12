// Integration tests against a THROWAWAY local Supabase stack (see .github/workflow-drafts/supabase-integration.yml).
// Real migrations, PostgREST grants, Storage API policies and Edge Function auth for all four features. Never the pilot:
// the URL must be loopback http (local-url.mjs), every request refuses redirects. With INT_REQUIRED=1 (the workflow)
// missing settings are an error, not a skip.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { checkLocalUrl } from "./local-url.mjs";

const RAW = process.env.INT_API_URL, ANON = process.env.INT_ANON_KEY, SERVICE = process.env.INT_SERVICE_KEY;
const missing = !RAW || !ANON || !SERVICE;
if (missing && process.env.INT_REQUIRED === "1") throw new Error("Integration settings are required (INT_API_URL, INT_ANON_KEY, INT_SERVICE_KEY)");
const skip = missing ? "local Supabase stack not configured" : false;
const URL_ = missing ? "" : checkLocalUrl(RAW);
const noRedirect = (u, o = {}) => fetch(u, { ...o, redirect: "error" });

let createClient, admin, prod, crew, outsider, anon;
const ids = { prodOrg: randomUUID(), planOrg: randomUUID(), otherOrg: randomUUID(), event: randomUUID(), req: randomUUID() };
const PDF = new TextEncoder().encode("%PDF-1.4\n% test plan\n");
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
const client = (key) => createClient(URL_, key, { auth: { persistSession: false }, global: { fetch: noRedirect } });

async function user(tag) {
  const email = `${tag}-${randomUUID()}@int.test`, password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const c = client(ANON); const s = await c.auth.signInWithPassword({ email, password }); if (s.error) throw s.error;
  return { c, id: data.user.id };
}
const must = (r, m) => { if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.data; };
/** Set a flag and prove exactly one row changed. */
async function flag(key, status) {
  const rows = must(await admin.from("feature_flags").update({ status, allow_users: [] }).eq("key", key).select("key, status"), `flag ${key}`);
  assert.equal(rows.length, 1, `flag ${key} must exist (one row updated)`); assert.equal(rows[0].status, status);
}
/** A denied write must leave the row exactly as it was (read back with the service client). */
async function unchanged(table, match, cols, attempt) {
  const q = () => admin.from(table).select(cols).match(match).single();
  const before = must(await q(), `read ${table}`);
  const r = await attempt();
  const after = must(await q(), `re-read ${table}`);
  assert.deepEqual(after, before, `${table} row unchanged`);
  return r;
}

before(async () => {
  if (skip) return;
  ({ createClient } = await import("@supabase/supabase-js"));
  admin = client(SERVICE); anon = client(ANON);
  [prod, crew, outsider] = await Promise.all([user("prod"), user("crew"), user("out")]);
  must(await admin.from("orgs").insert([{ id: ids.prodOrg, name: "Int Production", kind: "production" }, { id: ids.planOrg, name: "Int Planner", kind: "planner" },
    { id: ids.otherOrg, name: "Int Other", kind: "production" }]), "orgs");
  must(await admin.from("memberships").insert([{ org_id: ids.prodOrg, user_id: prod.id, role: "admin" }]), "memberships");
  const day = new Date(Date.now() + 86400e3).toISOString().slice(0, 10);
  must(await admin.from("events").insert({ id: ids.event, name: "Int Show", start_date: day, end_date: day, planner_org: ids.planOrg, production_org: ids.prodOrg }), "event");
  for (const k of ["workspaces", "ros", "floor_plans", "brand_overrides"]) await flag(k, "on");
  ids.room = must(await prod.c.rpc("ros_room_save", { p_event: ids.event, p_room: null, p_name: "Ballroom A", p_floor: null, p_capacity: null, p_notes: null }), "room");
  must(await admin.from("staffing_requests").insert({ id: ids.req, event_id: ids.event, position: "A1", work_date: day, call_time: "08:00", labor_org: ids.prodOrg, room_id: ids.room }), "request");
  must(await admin.from("offers").insert({ request_id: ids.req, event_id: ids.event, freelancer_id: crew.id, status: "confirmed" }), "offer");
});

const reserve = async (c, mime, bytes, title = "Plan") => c.rpc("room_plan_reserve", { p_event: ids.event, p_room: ids.room, p_title: title, p_mime: mime, p_bytes: bytes });
const row = (r) => (Array.isArray(r.data) ? r.data[0] : r.data);

test("workspaces: feature_on and ws_target_orgs not callable by anon; lookup returns only the caller's companies", { skip }, async () => {
  assert.ok((await anon.rpc("feature_on", { p_key: "workspaces" })).error, "anon feature_on");
  assert.ok((await anon.rpc("ws_target_orgs", { p_kind: "event", p_id: ids.event })).error, "anon ws_target_orgs");
  assert.deepEqual(must(await prod.c.rpc("ws_target_orgs", { p_kind: "event", p_id: ids.event }), "prod lookup"), [ids.prodOrg]);
  assert.deepEqual(must(await outsider.c.rpc("ws_target_orgs", { p_kind: "event", p_id: ids.event }), "outsider lookup"), []);
  assert.equal(must(await prod.c.rpc("feature_on", { p_key: "workspaces" }), "prod flag"), true);
});

test("run of show: direct writes refused and rows unchanged; timezone trigger holds; internal helpers not callable", { skip }, async () => {
  const r1 = await unchanged("event_rooms", { id: ids.room }, "name, ros_version", () => prod.c.from("event_rooms").update({ name: "Hacked" }).eq("id", ids.room));
  assert.ok(r1.error || (r1.data ?? []).length === 0, "direct room update");
  assert.ok((await prod.c.from("event_rooms").insert({ event_id: ids.event, name: "Direct" })).error, "direct room insert");
  await unchanged("events", { id: ids.event }, "timezone", () => prod.c.from("events").update({ timezone: "Europe/London" }).eq("id", ids.event));
  assert.ok((await prod.c.rpc("ros_event_tz_internal", { p_event: ids.event })).error, "internal tz helper");
  assert.equal((await outsider.c.rpc("ros_event_tz", { p_event: ids.event })).data, null, "outsider gets no time zone");
  assert.ok((await prod.c.rpc("ros_notify", { p_event: ids.event, p_room: ids.room, p_day: "2026-12-13", p_title: "x" })).error, "internal notify");
});

test("floor plans: reserve -> upload -> verify (caller token) -> publish -> signed URL by role; denials leave rows unchanged", { skip }, async () => {
  const r = row(await reserve(prod.c, "application/pdf", PDF.length)); assert.ok(r?.path);
  assert.ok((await anon.rpc("room_plan_reserve", { p_event: ids.event, p_room: ids.room, p_title: "x", p_mime: "application/pdf", p_bytes: 10 })).error, "anon reserve");
  await unchanged("room_plans", { id: r.plan_id }, "status, object_id", () => prod.c.from("room_plans").update({ status: "verified" }).eq("id", r.plan_id));
  assert.ok((await prod.c.rpc("room_plan_mark_verified", { p_plan: r.plan_id, p_actor: prod.id, p_object: randomUUID(), p_etag: "e", p_bytes: 1 })).error, "verifier RPC not user-callable");
  const st = prod.c.storage.from("room-plans");
  assert.equal((await st.upload(r.path, PDF, { contentType: "application/pdf", upsert: false })).error, null, "upload to reserved path");
  assert.ok((await st.upload(r.path, PDF, { contentType: "application/pdf", upsert: false })).error, "second upload refused");
  assert.ok((await st.upload(r.path, HTML, { contentType: "application/pdf", upsert: true })).error, "upsert/overwrite refused");
  assert.ok((await outsider.c.storage.from("room-plans").upload(r.path.replace(/[^/]+$/, `${randomUUID()}.pdf`), PDF, { contentType: "application/pdf" })).error, "unreserved path refused");
  const noAuth = await noRedirect(`${URL_}/functions/v1/plans-verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan: r.plan_id }) });
  assert.equal(noAuth.status, 401, "verifier needs a signed-in caller");
  assert.ok((await crew.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } })).error, "another user's token can't verify");
  assert.equal(must(await admin.from("room_plans").select("status").eq("id", r.plan_id).single(), "row").status, "pending", "still pending after refused verify");
  const v = await prod.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } }); assert.equal(v.error, null); assert.equal(v.data?.ok, true);
  const p = await prod.c.rpc("room_plan_publish", { p_plan: r.plan_id }); assert.equal(p.error, null); assert.equal(p.data, 1);
  const signed = await crew.c.storage.from("room-plans").createSignedUrl(r.path, 120); assert.equal(signed.error, null, "crew in the room can open it");
  checkLocalUrl(new URL(signed.data.signedUrl).origin);
  const body = new Uint8Array(await (await noRedirect(signed.data.signedUrl)).arrayBuffer());
  assert.deepEqual([...body.slice(0, 5)], [...PDF.slice(0, 5)], "stored bytes are the original upload");
  assert.ok((await outsider.c.storage.from("room-plans").createSignedUrl(r.path, 120)).error, "outsider can't sign");
  await flag("floor_plans", "off");
  assert.ok((await crew.c.storage.from("room-plans").createSignedUrl(r.path, 120)).error, "flag off: no signed URL");
  assert.ok((await reserve(prod.c, "application/pdf", 10)).error, "flag off: no reservation");
  await flag("floor_plans", "on");
});

test("floor plans: content that doesn't match its declared type is rejected and the object removed", { skip }, async () => {
  const r = row(await reserve(prod.c, "image/png", HTML.length, "Disguised"));
  assert.equal((await prod.c.storage.from("room-plans").upload(r.path, HTML, { contentType: "image/png" })).error, null);
  assert.ok((await prod.c.functions.invoke("plans-verify", { body: { plan: r.plan_id } })).error, "verifier refuses HTML sent as PNG");
  assert.equal(must(await admin.from("room_plans").select("status").eq("id", r.plan_id).single(), "row").status, "rejected");
  const left = await admin.storage.from("room-plans").list(r.path.split("/").slice(0, 2).join("/"));
  assert.ok(!(left.data ?? []).some((o) => r.path.endsWith(o.name)), "object deleted");
  assert.ok((await prod.c.rpc("room_plan_publish", { p_plan: r.plan_id })).error, "rejected plan can't publish");
});

test("branding: no direct write path (own row included), rows unchanged; RPCs enforce admin, contrast and flag", { skip }, async () => {
  await unchanged("profiles", { id: prod.id }, "accent_color, accent_source", () => prod.c.from("profiles").update({ accent_color: "#000000", accent_source: "personal" }).eq("id", prod.id));
  await unchanged("orgs", { id: ids.prodOrg }, "accent_color", () => prod.c.from("orgs").update({ accent_color: "#000000" }).eq("id", ids.prodOrg));
  await unchanged("profiles", { id: prod.id }, "accent_color, accent_source", () => prod.c.from("profiles").upsert({ id: prod.id, accent_color: "#000000" }));
  assert.equal((await prod.c.rpc("set_org_accent", { p_org: ids.prodOrg, p_color: "#1e88e5" })).error, null, "admin sets company color");
  assert.equal(must(await admin.from("orgs").select("accent_color").eq("id", ids.prodOrg).single(), "org").accent_color, "#1E88E5");
  await unchanged("orgs", { id: ids.otherOrg }, "accent_color", () => prod.c.rpc("set_org_accent", { p_org: ids.otherOrg, p_color: "#2E7D32" }));
  assert.ok((await prod.c.rpc("set_my_accent", { p_source: "personal", p_color: "#FFFF00" })).error, "unreadable color refused");
  assert.ok((await anon.rpc("set_my_accent", { p_source: "brand", p_color: null })).error, "anon refused");
  await flag("brand_overrides", "off");
  await unchanged("profiles", { id: prod.id }, "accent_color, accent_source", () => prod.c.rpc("set_my_accent", { p_source: "personal", p_color: "#2E7D32" }));
  await flag("brand_overrides", "on");
});
