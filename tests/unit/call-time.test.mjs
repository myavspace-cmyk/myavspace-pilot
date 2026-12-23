import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTime } from "../../src/lib/call-time.ts";
test("missing calls display TBD", () => {
  for (const value of [null, undefined, ""]) assert.equal(formatTime(value), "TBD");
});
test("midnight, noon and evening retain their formatting", () => {
  assert.equal(formatTime("00:00:00"), "12:00 AM");
  assert.equal(formatTime("12:00:00"), "12:00 PM");
  assert.equal(formatTime("19:05:00"), "7:05 PM");
});
