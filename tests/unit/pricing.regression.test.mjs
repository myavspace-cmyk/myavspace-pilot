// Regression guard: src/lib/plans.ts is the SUBSCRIPTION pricing module (used by /plans and /admin/signups). It was once
// overwritten by unrelated work; this pins its exports and formatting so that can't happen silently again.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as plans from "../../src/lib/plans.ts";

test("subscription pricing module keeps its exports and formatting", () => {
  assert.deepEqual(Object.keys(plans).sort(), ["annualText", "priceText"]);
  assert.equal(plans.priceText({ price: 0, pct: 0 }), "Free");
  assert.equal(plans.priceText({ price: 49, pct: 0 }), "$49.00/month");
  assert.equal(plans.priceText({ price: 49, pct: 3 }), "3% of completed payments", "percentage pricing wins");
  assert.equal(plans.annualText({ annual_price: 490 }), "$490.00/year");
  assert.equal(plans.annualText({ annual_price: null }), null);
  assert.equal(plans.annualText({ annual_price: 0 }), null);
});
