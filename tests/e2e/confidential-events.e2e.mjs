// Confidential events (migration 6, confidential-events.draft.sql), owner decision 6: per-company restrictions, each
// removable only by its own company with a reason; offline copies off by default; disclosure paths redacted; audit log.
// Needs CONF_SCHEMA=1 (migration 6 in the isolated stack).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, adminClient, RUN } from "./lib.mjs";

const skip = stackSkip || (process.env.CONF_SCHEMA !== "1" ? "confidential-events migration not in this stack (CONF_SCHEMA=1)" : false);
let W, A, C = {}, ev, req;
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  for (const k of ["planner", "productionAdmin", "otherProduction", "freelancer2", "inhouseTech"]) C[k] = await as(W.email[k]);
  ev = crypto.randomUUID();
  must(await A.from("events").insert({ id: ev, name: `E2E Secret Reveal ${RUN}`, venue: "Hidden Hall", city: "Chicago", start_date: "2027-08-01", end_date: "2027-08-01",
    planner_org: W.org.planner, production_org: W.org.production, time_zone: "America/Chicago" }), "event");
  req = crypto.randomUUID();
  must(await A.from("staffing_requests").insert({ id: req, event_id: ev, position: "A1", work_date: "2027-08-01", call_time: "08:00", hours: 8, headcount: 1, labor_org: W.org.labor, status: "open" }), "position");
  must(await A.from("gigs").insert({ request_id: req, event_id: ev, labor_org: W.org.labor, rate: 50, status: "open" }), "open gig");
});
const conf = async () => must(await C.productionAdmin.rpc("event_is_confidential", { p_event: ev }), "conf");
const offline = async () => must(await C.productionAdmin.rpc("event_offline_allowed", { p_event: ev }), "offline");

test("per-company restrictions: each company lifts only its own, with a reason; the show stays confidential while any remains", { skip }, async () => {
  assert.ok((await C.otherProduction.rpc("set_event_confidential", { p_event: ev, p_on: true, p_reason: null })).error, "outside company");
  must(await C.planner.rpc("set_event_confidential", { p_event: ev, p_on: true, p_reason: null }), "planner on");
  must(await C.productionAdmin.rpc("set_event_confidential", { p_event: ev, p_on: true, p_reason: null }), "production on");
  assert.ok((await C.planner.rpc("set_event_confidential", { p_event: ev, p_on: false, p_reason: "" })).error, "reason required");
  must(await C.productionAdmin.rpc("set_event_confidential", { p_event: ev, p_on: false, p_reason: "E2E our side public" }), "production lifts its own");
  assert.equal(await conf(), true, "planner's restriction remains");
  assert.match((await C.productionAdmin.rpc("set_event_confidential", { p_event: ev, p_on: false, p_reason: "x" })).error?.message ?? "", /only be lifted by that company/);
});
test("offline copies: off by default for confidential shows; on only when every restricting company allows (with a reason)", { skip }, async () => {
  assert.equal(await offline(), false);
  assert.ok((await C.planner.rpc("set_event_offline", { p_event: ev, p_allow: true, p_reason: "" })).error);
  must(await C.planner.rpc("set_event_offline", { p_event: ev, p_allow: true, p_reason: "E2E no signal" }), "allow");
  assert.equal(await offline(), true);
  must(await C.productionAdmin.rpc("set_event_confidential", { p_event: ev, p_on: true, p_reason: null }), "production on again");
  assert.equal(await offline(), false, "the new restriction starts with offline off");
});
test("disclosure: the open-gigs marketplace shows 'Confidential show, Chicago' and no venue to outside freelancers", { skip }, async () => {
  const g = must(await C.freelancer2.rpc("open_gigs"), "gigs").find((x) => x.gig_id && x.event_name?.startsWith("Confidential show"));
  assert.ok(g, "listed, redacted"); assert.equal(g.venue, null);
  assert.ok(!must(await C.freelancer2.rpc("open_gigs"), "gigs").some((x) => String(x.event_name).includes("Secret Reveal")));
});
test("audit: every change and reason is logged, visible only to the show's company admins, and can't be edited", { skip }, async () => {
  const log = must(await C.planner.from("event_confidentiality_log").select("action, reason").eq("event_id", ev), "log");
  assert.ok(log.some((l) => l.action === "off" && l.reason === "E2E our side public"));
  assert.equal(must(await C.otherProduction.from("event_confidentiality_log").select("id").eq("event_id", ev), "other").length, 0);
  assert.equal(must(await C.inhouseTech.from("event_confidentiality_log").select("id").eq("event_id", ev), "tech").length, 0);
  await C.productionAdmin.from("event_confidentiality_log").delete().eq("event_id", ev);
  assert.equal(must(await A.from("event_confidentiality_log").select("id").eq("event_id", ev), "after").length, log.length);
});
