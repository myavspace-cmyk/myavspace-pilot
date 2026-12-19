// Booking protection, enforced by the database (isolated stack only). Runs only when the reviewed booking-protection
// migration (#60 proposal) is present in the stack: BOOKING_SCHEMA=1. The D5 time-zone case is mandatory in V1.
// Covers the owner's requirements: simultaneous acceptance, cross-company bookings, offer expiry, unauthorized
// rescheduling, overnight calls, time zones, both DST transitions, ambiguous and missing local times, unknown times.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, adminClient, RUN } from "./lib.mjs";

const skip = stackSkip || (process.env.BOOKING_SCHEMA !== "1" ? "booking-protection migration not in this stack (BOOKING_SCHEMA=1)" : false);
let W, A, P, PR, LA, F, F2, OUT;
before(async () => { if (stackSkip) return; W = await world(); A = await adminClient();
  if (skip) return;
  [P, PR, LA, F, F2, OUT] = await Promise.all(["planner", "productionAdmin", "laborProvider", "freelancer", "freelancer2", "otherProduction"].map((k) => as(W.email[k]))); });

/** A show with one routed position at a given local date/time/hours in a time zone; returns { event, req }. */
async function show(date, call, hours, tz = "America/Chicago", prodClient = PR, prodOrg = W.org.production) {
  const id = crypto.randomUUID();
  must(await A.from("events").insert({ id, name: `E2E BP ${RUN} ${date} ${call ?? "tbd"}`, venue: "Hall", city: "X", start_date: date, end_date: date,
    planner_org: W.org.planner, production_org: prodOrg, time_zone: tz }), "event");
  const q = must(await prodClient.rpc("save_quote", { p_event: id, p_quote: null, p_title: "E2E", p_lines: [{ label: "A", qty: 1, rate: 1 }], p_tax: 0, p_valid: date, p_notes: "", p_send: true }), "quote");
  must(await P.rpc("approve_quote", { p_quote: q }), "approve");
  must(await prodClient.rpc("create_staffing_request", { p_event: id, p_position: "A1", p_date: date, p_call: call, p_hours: hours, p_headcount: 1 }), "position");
  const req = must(await prodClient.from("staffing_requests").select("id").eq("event_id", id).single(), "req").id;
  must(await prodClient.rpc("route_staffing", { p_request: req, p_labor_org: W.org.labor }), "route");
  return { event: id, req };
}
const offer = async (req, who = F) => must(await LA.rpc("send_offer", { p_request: req, p_freelancer: who.uid, p_pay: 50 }), "offer");
const accept = (c, o) => c.rpc("respond_offer", { p_offer: o, p_accept: true });
const status = async (o) => must(await A.from("offers").select("status").eq("id", o).single(), "status").status;

test("simultaneous acceptance of two overlapping offers (two devices): exactly one is booked", { skip }, async () => {
  for (let i = 0; i < 3; i++) {
    const a = await show("2027-02-10", "08:00", 8), b = await show("2027-02-10", "12:00", 6);
    const [oa, ob] = [await offer(a.req), await offer(b.req)];
    const F_b = await as(W.email.freelancer);                                            // second device
    const [ra, rb] = await Promise.all([accept(F, oa), accept(F_b, ob)]);
    assert.equal([ra, rb].filter((r) => !r.error).length, 1, "exactly one accept succeeds");
    assert.match((ra.error ?? rb.error).message, /overlaps a call you already booked/);
    assert.deepEqual([await status(oa), await status(ob)].sort(), ["confirmed", "sent"]);
  }
});
test("cross-company: a booking with another production company still blocks an overlapping accept", { skip }, async () => {
  const mine = await show("2027-02-11", "09:00", 8), theirs = await show("2027-02-11", "15:00", 4, "America/Chicago", OUT, W.org.production2);
  must(await accept(F, await offer(mine.req)), "first");
  assert.match((await accept(F, await offer(theirs.req))).error?.message ?? "", /overlaps a call you already booked/);
});
test("no freelancer override exists; the sending company resolves (change the call), then accept succeeds", { skip }, async () => {
  const a = await show("2027-02-12", "08:00", 8), b = await show("2027-02-12", "14:00", 4);
  must(await accept(F, await offer(a.req)), "a"); const ob = await offer(b.req);
  assert.ok((await F.rpc("respond_offer", { p_offer: ob, p_accept: true, p_override: "please" })).error, "no override parameter");
  must(await LA.rpc("change_call", { p_offer: ob, p_call: "16:30", p_hours: 4, p_location: "", p_reason: "resolve conflict" }), "resolve");
  must(await F.rpc("respond_call_change", { p_offer: ob, p_can_make: true }), "ack");
  must(await accept(F, ob), "now fits");
});
test("unauthorized rescheduling: another company, the planner or the technician can't change the call", { skip }, async () => {
  const s = await show("2027-02-13", "08:00", 8); const o = await offer(s.req); must(await accept(F, o), "book");
  for (const who of [OUT, P, F]) assert.ok((await who.rpc("change_call", { p_offer: o, p_call: "06:00", p_hours: 8, p_location: "", p_reason: "x" })).error);
});
test("offer expiry is enforced by the server, including the emergency-replacement default", { skip }, async () => {
  const s = await show("2027-02-14", "08:00", 8); const o = await offer(s.req);
  const row = must(await A.from("offers").select("expires_at, urgency").eq("id", o).single(), "row");
  assert.ok(row.expires_at, "expiry set at send"); assert.ok(new Date(row.expires_at) <= new Date("2027-02-14T14:00:00Z"), "never after the call");
  must(await A.from("offers").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", o), "age it");
  assert.match((await accept(F, o)).error?.message ?? "", /expired/);
});
test("overnight: 20:00 + 8 h blocks a 02:00 call next day; back-to-back (ends exactly at start) does not", { skip }, async () => {
  const night = await show("2027-02-15", "20:00", 8), early = await show("2027-02-16", "02:00", 4), after = await show("2027-02-16", "04:00", 4);
  must(await accept(F, await offer(night.req)), "night");
  assert.ok((await accept(F, await offer(early.req))).error, "overlap across midnight");
  must(await accept(F, await offer(after.req)), "back-to-back is fine");
});
test("time zones: compared in absolute time (09:00 New York + 4 h vs 12:30 Chicago = 30 min apart)", { skip }, async () => {
  const ny = await show("2027-02-17", "09:00", 4, "America/New_York"), chi = await show("2027-02-17", "12:30", 2);
  must(await accept(F2, await offer(ny.req, F2)), "ny"); must(await accept(F2, await offer(chi.req, F2)), "no overlap");
});
test("DST spring forward: 01:00 + 3 h ends 05:00 local, so 04:30 is blocked; 02:30 is refused at entry", { skip }, async () => {
  const a = await show("2027-03-14", "01:00", 3), b = await show("2027-03-14", "04:30", 1);
  must(await accept(F, await offer(a.req)), "a"); assert.ok((await accept(F, await offer(b.req))).error);
  const id = crypto.randomUUID();
  must(await A.from("events").insert({ id, name: `E2E gap ${RUN}`, venue: "H", city: "X", start_date: "2027-03-14", end_date: "2027-03-14", planner_org: W.org.planner, production_org: W.org.production, time_zone: "America/Chicago" }), "ev");
  assert.match((await PR.rpc("create_staffing_request", { p_event: id, p_position: "A1", p_date: "2027-03-14", p_call: "02:30", p_hours: 2, p_headcount: 1 })).error?.message ?? "", /doesn't exist/);
});
test("DST fall back: 00:00 + 3 h ends 02:00 local, so 02:30 is allowed; an unpinned ambiguous 01:30 call is treated conservatively", { skip }, async () => {
  const a = await show("2026-11-01", "00:00", 3), b = await show("2026-11-01", "02:30", 2);
  must(await accept(F2, await offer(a.req, F2)), "a"); must(await accept(F2, await offer(b.req, F2)), "30 min gap, allowed");
  const amb = await show("2026-11-01", "01:30", 1), late = await show("2026-11-01", "02:15", 1);
  const F3 = await as(W.email.dualRole);
  must(await accept(F3, await offer(amb.req, F3)), "ambiguous booked");
  assert.ok((await accept(F3, await offer(late.req, F3))).error, "overlaps the second possible occurrence");
});
test("TBD call: accepting needs explicit agreement; once booked it occupies the whole local day", { skip }, async () => {
  const tbd = await show("2027-02-18", null, 8), any = await show("2027-02-18", "22:00", 1);
  const o = await offer(tbd.req);
  assert.match((await accept(F, o)).error?.message ?? "", /no time yet/, "plain accept refused");
  must(await F.rpc("respond_offer", { p_offer: o, p_accept: true, p_tbd_agree: true }), "accept with agreement");
  assert.ok(must(await A.from("offers").select("tbd_agreed_at").eq("id", o).single(), "row").tbd_agreed_at);
  assert.ok((await accept(F, await offer(any.req))).error, "whole day blocked");
});
test("TBD call: setting the time later needs the technician's confirmation", { skip }, async () => {
  const tbd = await show("2027-02-22", null, 8); const o = await offer(tbd.req);
  must(await F.rpc("respond_offer", { p_offer: o, p_accept: true, p_tbd_agree: true }), "accept");
  must(await LA.rpc("change_call", { p_offer: o, p_call: "09:00", p_hours: 8, p_location: "", p_reason: "time set" }), "set time");
  assert.equal(must(await A.from("offers").select("change_pending").eq("id", o).single(), "row").change_pending, true);
});
test("time zone: an event can't be created without one, and unknown zones are refused", { skip: stackSkip }, async () => {
  const base = { name: `E2E tz ${RUN}`, venue: "H", city: "X", start_date: "2027-03-01", end_date: "2027-03-01", planner_org: W.org.planner, production_org: W.org.production };
  assert.ok((await A.from("events").insert({ id: crypto.randomUUID(), ...base })).error, "no default");
  assert.match((await A.from("events").insert({ id: crypto.randomUUID(), ...base, time_zone: "Mars/Olympus" })).error?.message ?? "", /Unknown time zone/);
});
test("cancellation: accepted terms snapshot is preserved; no fee amount is computed while values are pending approval", { skip }, async () => {
  const s = await show("2027-02-19", "08:00", 8); const o = await offer(s.req);
  const before = must(await A.from("offers").select("cancellation_terms").eq("id", o).single(), "terms").cancellation_terms;
  must(await accept(F, o), "book");
  const row = must(await A.from("offers").select("cancellation_terms, terms_accepted_at").eq("id", o).single(), "row");
  assert.deepEqual(row.cancellation_terms, before); assert.ok(row.terms_accepted_at);
  assert.ok(JSON.stringify(row.cancellation_terms).includes("pending-approval"), "fee values not set");
});
