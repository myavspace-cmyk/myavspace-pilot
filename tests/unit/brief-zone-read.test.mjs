import { test } from "node:test";
import assert from "node:assert/strict";
import { readBriefsWithOptionalZone } from "../../src/lib/brief-zone-read.ts";
const missing = { data: null, error: { code: "42703", message: "column briefs.time_zone does not exist" } };
const ok = { data: [], error: null };
for (const flagOn of [false, true]) {
  test(`D5 installed, flag=${flagOn}`, async () => {
    const calls = [];
    const r = await readBriefsWithOptionalZone(async zone => { calls.push(zone); return ok; }, flagOn);
    assert.deepEqual(calls, [true]); assert.equal(r.zoneOn, true); assert.equal(r.result, ok);
  });
  test(`D5 absent, flag=${flagOn}`, async () => {
    const calls = [];
    const r = await readBriefsWithOptionalZone(async zone => { calls.push(zone); return zone ? missing : ok; }, flagOn);
    assert.deepEqual(calls, flagOn ? [true] : [true, false]);
    assert.equal(r.zoneOn, false); assert.equal(r.result, flagOn ? missing : ok);
  });
}
test("unrelated errors are never hidden", async () => {
  const error = { data: null, error: { code: "42703", message: "column other does not exist" } };
  const calls = [];
  const r = await readBriefsWithOptionalZone(async z => { calls.push(z); return error; }, false);
  assert.deepEqual(calls, [true]); assert.equal(r.result, error);
});
test("legacy read errors propagate", async () => {
  const failure = { data: null, error: { code: "42501", message: "permission denied" } };
  const r = await readBriefsWithOptionalZone(async z => z ? missing : failure, false);
  assert.equal(r.result, failure);
});
