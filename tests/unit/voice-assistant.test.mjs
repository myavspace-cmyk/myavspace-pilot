import { test } from "node:test";
import assert from "node:assert/strict";
import { approvedAccount, assistantInstructions, MAX_SDP_BYTES, pilotAllows, sameOrigin, validOffer } from "../../src/lib/voice-assistant-policy.ts";

test("pilot access requires an exact explicitly configured user ID", () => {
  assert.equal(pilotAllows("u1", undefined), false);
  assert.equal(pilotAllows("", "u1"), false);
  assert.equal(pilotAllows("u1", " u2, u1 "), true);
  assert.equal(pilotAllows("u1", "u10"), false);
});
test("session requests must be same origin", () => {
  assert.equal(sameOrigin("https://app.example", "https://app.example/api/session"), true);
  for (const origin of [null, "null", "https://evil.example", "https://app.example.evil", "https://app.example/path"]) {
    assert.equal(sameOrigin(origin, "https://app.example/api/session"), false);
  }
});
test("missing, suspended or blocked account state fails closed", () => {
  const active = { approval: "approved", blocked: false, suspended_until: null };
  assert.equal(approvedAccount([active]), true);
  for (const rows of [null, [], [active, active], [{ ...active, blocked: true }],
    [{ ...active, approval: "pending" }], [{ ...active, suspended_until: "2030-01-01" }], [{ approval: "approved" }]]) {
    assert.equal(approvedAccount(rows), false);
  }
});
test("only bounded audio SDP offers pass validation", () => {
  assert.equal(validOffer("v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111"), true);
  assert.equal(validOffer("v=0\r\nm=video"), false);
  assert.equal(validOffer("v=0\nm=audio" + "a".repeat(MAX_SDP_BYTES)), false);
});
test("instructions restrict the pilot to navigation and known workspace names", () => {
  const prompt = assistantInstructions(["planner", "planner", "unknown"]);
  assert.match(prompt, /workspace types: planner/);
  assert.doesNotMatch(prompt, /unknown/);
  assert.match(prompt, /cannot read live account records or make changes/);
});
