import { test } from "node:test";
import assert from "node:assert/strict";
import { assistantAccess } from "../../src/lib/ai-access-policy.ts";

const base = { userId: "member", general: true, voice: true, metered: true, lookups: true, keyPresent: true, pilotAllowed: false };
test("general access requires all production gates and an authenticated member", () => {
  assert.equal(assistantAccess(base), true);
  for (const k of ["voice", "metered", "lookups", "keyPresent"])
    assert.equal(assistantAccess({ ...base, [k]: false, pilotAllowed: true }), false, k);
  assert.equal(assistantAccess({ ...base, userId: "" }), false);
});
test("pilot remains restricted to explicitly listed users", () => {
  assert.equal(assistantAccess({ ...base, general: false }), false);
  assert.equal(assistantAccess({ ...base, general: false, pilotAllowed: true }), true);
});
