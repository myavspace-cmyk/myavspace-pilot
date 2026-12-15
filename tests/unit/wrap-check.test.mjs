// Wrap verification and check-to-task (src/lib/wrap-check.ts, src/lib/check-task.ts). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wrapVerification } from "../../src/lib/wrap-check.ts";
import { checkTaskTitle } from "../../src/lib/check-task.ts";
import { consistencyChecks } from "../../src/lib/consistency.ts";

const R = (id, status, end_date, vendor = "Acme Rentals") => ({ id, vendor, end_date, status, summary: "2 × Projector" });
test("before the day after the show: nothing to verify, never 'wrapped'", () => {
  const v = wrapVerification({ today: "2027-03-10", end: "2027-03-10", gear: [{ qty: 4, status: "loaded" }], rentals: [] });
  assert.deepEqual(v, { ended: false, complete: false, items: [] });
});
test("after the show: gear out, damage, late, never-delivered and due-soon rentals; returned rentals are fine", () => {
  const v = wrapVerification({ today: "2027-03-12", end: "2027-03-10",
    gear: [{ qty: 4, status: "loaded" }, { qty: 2, status: "packed" }, { qty: 9, status: "returned" }, { qty: 1, status: "damaged" }],
    rentals: [R("a", "returned", "2027-03-11"), R("b", "delivered", "2027-03-11"), R("c", "accepted", "2027-03-11", "Beta AV"), R("d", "delivered", "2027-03-13"), R("e", "delivered", "2027-03-20")] });
  assert.equal(v.ended, true); assert.equal(v.complete, false);
  assert.deepEqual(v.items.map((x) => [x.id, x.level]), [["wrap-gear-out", "warn"], ["wrap-damaged", "info"], ["wrap-rental-late-b", "warn"], ["wrap-rental-nodeliver-c", "warn"], ["wrap-rental-due-d", "info"]]);
  assert.match(v.items[0].text, /^6 gear units not checked back in/);
  assert.match(v.items[3].text, /Beta AV .* never marked delivered/);
});
test("wrapped: everything back, damage alone doesn't block (it's a note)", () => {
  const v = wrapVerification({ today: "2027-03-12", end: "2027-03-10", gear: [{ qty: 9, status: "returned" }, { qty: 1, status: "damaged" }], rentals: [R("a", "returned", "2027-03-11")] });
  assert.equal(v.complete, true); assert.deepEqual(v.items.map((x) => x.id), ["wrap-damaged"]);
});
test("wrap items appear in the event checks, linked to the wrap page", () => {
  const out = consistencyChecks({ eventId: "EV", start: "2027-03-10", end: "2027-03-10", reqs: [], gear: null, minCalls: null,
    wrap: { items: [{ id: "wrap-gear-out", level: "warn", text: "6 gear units not checked back in after the show" }] } });
  assert.deepEqual(out, [{ id: "wrap-gear-out", level: "warn", text: "6 gear units not checked back in after the show", href: "/events/EV/wrap" }]);
});
test("check task title: prefixed, control characters removed, capped at 200", () => {
  assert.equal(checkTaskTitle(" Crew requested\nbut no gear "), "Check: Crew requested but no gear");
  assert.equal(checkTaskTitle("x".repeat(500)).length, 200);
});
test("add-as-task: own switch checked on the server; existing save_task; duplicate guard; planners/labor use their own company", () => {
  const a = readFileSync("src/app/events/[id]/check-actions.ts", "utf8"), pg = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(a, /^"use server";/);
  assert.match(a, /!featureOn\("consistency_checks"\) \|\| !featureOn\("check_tasks"\)/);
  assert.match(a, /rpc\("save_task"/); assert.match(a, /\.eq\("title", title\)/);
  assert.doesNotMatch(a, /^export (const|function) /m, "use-server files export async functions only");
  assert.match(pg, /!checksRole \|\| !featureOn\("check_tasks"\) \? null/);
  assert.match(pg, /\.eq\("renter_org", prodOrg\)/);
});
