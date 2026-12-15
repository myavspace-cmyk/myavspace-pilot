// Pay display rules (src/lib/pay.ts): freelancer pay transparency. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { payRate, payLabel, payEstimate, payTotal, payMissing, ESTIMATE_NOTE } from "../../src/lib/pay.ts";

test("labels by unit; Postgres numeric strings accepted; default unit is hour", () => {
  assert.equal(payLabel({ pay_rate: "55.00", pay_unit: "hour" }), "$55/h");
  assert.equal(payLabel({ pay_rate: 52.5 }), "$52.50/h");
  assert.equal(payLabel({ pay_rate: 400, pay_unit: "day" }), "$400/day");
  assert.equal(payLabel({ pay_rate: 250, pay_unit: "flat" }), "$250 flat");
  assert.equal(payLabel({ pay_rate: 9, pay_unit: "week" }), "$9 per week", "unknown units are named, never shown as hourly");
  assert.equal(payLabel([{ pay_rate: 50 }]), "$50/h", "embedded one-to-one may arrive as an array");
});
test("hidden or missing pay is null, never $0", () => {
  for (const p of [null, undefined, {}, { pay_rate: null }, { pay_rate: 0 }, { pay_rate: "abc" }, []]) { assert.equal(payRate(p), null); assert.equal(payLabel(p), null); }
});
test("estimates: hourly x hours; day and flat per call; unknown hours or rate -> null", () => {
  assert.equal(payEstimate({ pay_rate: 55 }, 10), 550);
  assert.equal(payEstimate({ pay_rate: 52.5 }, 7.5), 393.75);
  assert.equal(payEstimate({ pay_rate: 55 }, null), null);
  assert.equal(payEstimate({ pay_rate: 400, pay_unit: "day" }, 12), 400);
  assert.equal(payEstimate({ pay_rate: 250, pay_unit: "flat" }, null), 250);
  assert.equal(payEstimate(null, 10), null);
});
test("totals count calls without a rate as unknown instead of $0", () => {
  assert.deepEqual(payTotal([{ pay: { pay_rate: 55 }, hours: 10 }, { pay: null, hours: 8 }, { pay: { pay_rate: 400, pay_unit: "day" }, hours: 10 }]), { total: 950, unknown: 1 });
  assert.deepEqual(payTotal([]), { total: 0, unknown: 0 });
});
test("no page shows a hidden or missing rate as $0", () => {
  for (const f of ["src/app/events/[id]/page.tsx", "src/app/schedule/page.tsx", "src/app/FreelancerHome.tsx"]) {
    const s = readFileSync(f, "utf8");
    assert.doesNotMatch(s, /pay_rate \?\? 0\)\}\/h|e\.pay \?\? 0/, f);
    assert.match(s, /from "@\/lib\/pay"/, f);
  }
});

test("missing pay is explained by who is looking: not recorded vs hidden by design", () => {
  assert.deepEqual(payMissing({ kind: "crew" }), { text: "Pay not on record: ask the company before accepting", reason: "not-recorded" });
  assert.deepEqual(payMissing({ kind: "company", inHouse: false, coordinator: false, sentBy: "Lakeside Labor" }), { text: "Pay set by Lakeside Labor", reason: "hidden" });
  assert.equal(payMissing({ kind: "company", inHouse: false, coordinator: false }).text, "Pay set by the labor company");
  assert.deepEqual(payMissing({ kind: "company", inHouse: true, coordinator: false }), { text: "Pay visible to labor coordinators", reason: "hidden" });
  assert.deepEqual(payMissing({ kind: "company", inHouse: true, coordinator: true }), { text: "Pay not on record", reason: "not-recorded" });
});
test("the estimate caveat names overtime, minimum calls and unpaid breaks", () => {
  assert.match(ESTIMATE_NOTE, /overtime/); assert.match(ESTIMATE_NOTE, /minimum calls/); assert.match(ESTIMATE_NOTE, /unpaid breaks/);
});
test("show page: a labor company looking at its own crew is never told 'set by' itself", () => {
  const s = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(s, /inHouse: r\.labor_org === prodOrg \|\| role === "labor"/);
});
test("home pay display is behind the pay_transparency switch; the $0 fixes are not", () => {
  const h = readFileSync("src/app/FreelancerHome.tsx", "utf8");
  assert.match(h, /const payOn = featureOn\("pay_transparency"\);/); assert.match(h, /\{payOn && <div className="small">\{payLine\(r\)\}<\/div>\}/);
  assert.doesNotMatch(readFileSync("src/app/schedule/page.tsx", "utf8") + readFileSync("src/app/events/[id]/page.tsx", "utf8"), /featureOn\("pay_transparency"\)/);
});
