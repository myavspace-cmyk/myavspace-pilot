// Change-order approvals against the real database functions (isolated stack only): duplicate submissions, stale and
// revised amounts, unauthorized users and simultaneous attempts. Backs the mobile approvals page (PR #54), which calls
// the same respond_change RPC.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip, world, adminClient, withTz, RUN } from "./lib.mjs";

let W, P, P2, PR, OUT;
before(async () => { if (skip) return; W = await world();
  // P2: the same planner signed in on a second device.
  [P, P2, PR, OUT] = await Promise.all(["planner", "planner", "productionAdmin", "otherProduction"].map((k) => as(W.email[k]))); });
const L = (label, qty, rate) => [{ label, qty, rate }];

async function priced(title, revs) {
  const ev = crypto.randomUUID();
  const admin = await adminClient();
  must(await admin.from("events").insert(await withTz(admin, { id: ev, name: `E2E Change ${title} ${RUN}`, venue: "Hall", city: "Chicago", start_date: W.dates.upcoming, end_date: W.dates.upcoming, planner_org: W.org.planner, production_org: W.org.production })), "change event");
  const q = must(await PR.rpc("save_quote", { p_event: ev, p_quote: null, p_title: `E2E ${title}`, p_lines: L("Audio", 1, 1000), p_tax: 0, p_valid: W.dates.upcoming, p_notes: "E2E", p_send: true }), "quote");
  await P.rpc("approve_quote", { p_quote: q }); // may already be approved by another test: changes only need one
  must(await P.rpc("request_change", { p_event: ev, p_title: `E2E ${title}`, p_details: "E2E" }), "request");
  const c = must(await P.from("change_requests").select("id").eq("event_id", ev).eq("title", `E2E ${title}`).single(), "change").id;
  for (const total of revs) must(await PR.rpc("propose_change", { p_change: c, p_lines: L("Projector", 1, total), p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" }), "propose");
  return c;
}
const status = async (c) => must(await P.from("change_requests").select("status").eq("id", c).single(), "status").status;

test("duplicate submission: the second answer is refused and changes nothing", { skip }, async () => {
  const c = await priced("dup", [500]);
  must(await P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "approve", p_note: "" }), "approve");
  const again = await P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "decline", p_note: "" });
  assert.match(again.error?.message ?? "", /no revision waiting/i); assert.equal(await status(c), "approved");
});
test("stale and revised amounts: answering an older revision is refused; the latest one can be answered", { skip }, async () => {
  const c = await priced("stale", [500, 750]);
  const old = await P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "approve", p_note: "" });
  assert.match(old.error?.message ?? "", /replaced by revision 2/); assert.equal(await status(c), "proposed");
  const latest = must(await P.from("change_revisions").select("rev_no, total").eq("change_id", c).order("rev_no", { ascending: false }).limit(1).single(), "latest");
  assert.deepEqual([latest.rev_no, Number(latest.total)], [2, 750]);
  must(await P.rpc("respond_change", { p_change: c, p_rev: 2, p_action: "approve", p_note: "" }), "approve latest");
});
test("unauthorized: production and an unrelated company can't answer; nothing changes", { skip }, async () => {
  const c = await priced("auth", [300]);
  for (const who of [PR, OUT]) assert.ok((await who.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "approve", p_note: "" })).error);
  assert.equal((await OUT.from("change_requests").select("id").eq("id", c)).data?.length ?? 0, 0, "rival can't even see it");
  assert.equal(await status(c), "proposed");
  assert.match((await P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "revise", p_note: " " })).error?.message ?? "", /Say what should be revised/);
});
test("simultaneous attempts from two devices: exactly one wins, the other is refused, the result is consistent", { skip }, async () => {
  for (let i = 0; i < 3; i++) {
    const c = await priced(`race-${i}`, [400]);
    const [a, b] = await Promise.all([
      P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "approve", p_note: "" }),
      P2.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "decline", p_note: "" })]);
    assert.equal([a, b].filter((r) => !r.error).length, 1, "exactly one answer recorded");
    const loser = a.error ? a : b; assert.match(loser.error.message, /no revision waiting/i);
    assert.equal(await status(c), a.error ? "declined" : "approved", "status matches the winner");
  }
});
