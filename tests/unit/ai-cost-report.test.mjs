import { test } from "node:test";
import assert from "node:assert/strict";
import { costWindow, parseCostBuckets, pricingScenario } from "../../src/lib/ai-cost-report.ts";

test("pricing scenarios allocate costs across paying seats with a gross margin", () => {
  assert.deepEqual(pricingScenario(100, "10", "50"), { costPerSeat: 10, pricePerSeat: 20 });
  assert.deepEqual(pricingScenario(100, "10", "0"), { costPerSeat: 10, pricePerSeat: 10 });
  for (const [seats, margin] of [["0", "50"], ["10", "100"], ["-1", "20"], ["10", ""], ["1.5", "20"]])
    assert.equal(pricingScenario(100, seats, margin), null);
  assert.equal(pricingScenario(-1, "10", "20"), null);
});

test("cost windows use complete UTC calendar months", () => {
  const now = new Date("2026-01-15T13:30:00Z");
  const current = costWindow("month", now), prior = costWindow("previous", now);
  assert.equal(new Date(current.start * 1000).toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(new Date(prior.start * 1000).toISOString(), "2025-12-01T00:00:00.000Z");
  assert.equal(prior.end, current.start);
  assert.equal(costWindow("invalid", now).period, "month");
});
test("cost reports include adjustments and reject other projects or currencies", () => {
  const row = (value, project_id = "proj_ai", currency = "usd") => ({ project_id, amount: { value, currency } });
  const bucket = (...results) => [{ start_time: 123, results }];
  assert.deepEqual(parseCostBuckets(bucket(row(3), row(-1)), "proj_ai"), [{ start: 123, amount: 2 }]);
  assert.equal(parseCostBuckets(bucket(row(1, "proj_other")), "proj_ai"), null);
  assert.equal(parseCostBuckets(bucket(row(1, "proj_ai", "eur")), "proj_ai"), null);
  assert.equal(parseCostBuckets(bucket(row(NaN)), "proj_ai"), null);
  assert.equal(parseCostBuckets(null, "proj_ai"), null);
  assert.deepEqual(parseCostBuckets([], "proj_ai"), []);
});
