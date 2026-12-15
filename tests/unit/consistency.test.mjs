// Labor and equipment consistency checks (src/lib/consistency.ts). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consistencyChecks } from "../../src/lib/consistency.ts";

const R = (id, o = {}) => ({ id, position: "A1 — Audio Engineer", work_date: "2026-12-20", hours: 10, headcount: 1, status: "routed", labor_org: "L", department: "Audio", ...o });
const base = { eventId: "E", start: "2026-12-20", end: "2026-12-21", reqs: [R("a")], gear: null, minCalls: null };
const ids = (x) => x.map((i) => i.id);

test("nothing to report: empty list (the page hides the section)", () => {
  assert.deepEqual(consistencyChecks(base), []);
  assert.deepEqual(consistencyChecks({ ...base, gear: [{ department: "Audio", qty: 6 }] }), []);
});
test("crew dated outside the show is a note that names load-in/strike, not a warning", () => {
  const x = consistencyChecks({ ...base, reqs: [R("a", { work_date: "2026-12-19" }), R("b", { work_date: "2026-12-22", position: "V1" })] });
  assert.equal(x[0].level, "info"); assert.match(x[0].text, /2 crew positions dated outside the show dates \(A1 — Audio Engineer, V1\): check it's a load-in or strike day/);
});
test("gear for a department with no crew is a warning; crew with no gear is a note", () => {
  const x = consistencyChecks({ ...base, gear: [{ department: "Video", qty: 3 }, { department: "Video", qty: 1 }] });
  assert.deepEqual(ids(x), ["gear-only:Video", "crew-only:Audio"], "warnings first");
  assert.equal(x[0].text, "Video: 4 gear units listed but no video crew requested"); assert.equal(x[1].level, "info");
});
test("gear without a department is reported, not silently matched", () => {
  assert.ok(ids(consistencyChecks({ ...base, gear: [{ department: "Audio", qty: 2 }, { department: null, qty: 5 }] })).includes("gear-undept"));
});
test("crew but an empty gear list, and gear but no crew", () => {
  assert.deepEqual(ids(consistencyChecks({ ...base, gear: [] })), ["no-gear"]);
  assert.deepEqual(ids(consistencyChecks({ ...base, reqs: [], gear: [{ department: "Audio", qty: 2 }] })), ["no-crew"]);
  assert.deepEqual(consistencyChecks({ ...base, reqs: [], gear: [] }), [], "a show with neither is not flagged");
});
test("positions with no headcount left (split or released) are ignored", () => {
  assert.deepEqual(consistencyChecks({ ...base, reqs: [R("a"), R("z", { headcount: 0, department: "Video", work_date: "2027-01-01" })], gear: [{ department: "Audio", qty: 1 }] }), []);
});
test("minimum call: only for the labor company's own rates, matched by position name (case-insensitive)", () => {
  const x = consistencyChecks({ ...base, reqs: [R("a", { hours: 6 }), R("b", { hours: 8 }), R("c", { hours: 4, labor_org: "M" })], minCalls: [{ labor_org: "L", position: "a1 — audio engineer", min_hours: 8 }] });
  assert.deepEqual(ids(x), ["min:a"]); assert.match(x[0].text, /6 h requested, below your 8 h minimum call/);
});
test("no gear access or not a labor company: those checks don't run (nothing inferred)", () => {
  assert.deepEqual(consistencyChecks({ ...base, reqs: [R("a", { hours: 1 })] }), []);
});
test("page: read-only, gated like the tracker, gear only with access, rates only for labor, failures shown", () => {
  const src = readFileSync("src/lib/consistency.ts", "utf8"); assert.doesNotMatch(src, /\.(insert|update|upsert|delete|rpc)\(/);
  const page = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(page, /const minQ = checksRole === "labor" \? await sb\.from\("labor_bill_rates"\)/);
  assert.match(page, /gear: seesGear \?/); assert.match(page, /const checksError = progressError \|\| !!minQ\?\.error/);
  assert.match(page, /\{checksRole && <ConsistencyChecks issues=\{issues\} error=\{checksError\} eventId=\{id\} taskOrg=\{taskOrg\}/);
  assert.match(page, /const checksRole = featureOn\("consistency_checks"\) \? engineRole : null;/, "ships disabled");
  const comp = readFileSync("src/app/events/[id]/ConsistencyChecks.tsx", "utf8");
  assert.match(comp, /if \(error\) return <div className="flash err small" role="alert" data-testid="checks-error">/);
});
