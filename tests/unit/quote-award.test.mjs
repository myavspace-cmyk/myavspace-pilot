import { test } from "node:test";
import assert from "node:assert/strict";
import { awardArgs } from "../../src/lib/quote-award.ts";
import { validZone } from "../../src/lib/time-zones.ts";
test("legacy award omits optional arguments", () => {
  assert.deepEqual(awardArgs("r", "", false, validZone), { ok: true, value: { p_req: "r" } });
});
test("supplied invalid zones never fall back to the existing zone", () => {
  for (const z of ["", "  ", "Mars/Base", "x".repeat(70)]) assert.deepEqual(awardArgs("r", z, true, validZone), { ok: false });
});
test("valid zone is sent without implicit override confirmation", () => {
  assert.deepEqual(awardArgs("r", " America/New_York ", true, validZone), { ok: true, value: { p_req: "r", p_time_zone: "America/New_York" } });
});
