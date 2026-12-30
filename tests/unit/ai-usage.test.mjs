import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_VOICE_SECONDS, MAX_WAV_BYTES, parseUsage, wavSeconds } from "../../src/lib/ai-usage.ts";

function wav(rate, samples) {
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(samples * 2, 40);
  return b;
}
test("voice duration is calculated from verified PCM bytes and rounded up", () => {
  assert.equal(wavSeconds(wav(24000, 1)), 1);
  assert.equal(wavSeconds(wav(44100, 44101)), 2);
  assert.equal(wavSeconds(wav(48000, 48000 * MAX_VOICE_SECONDS)), MAX_VOICE_SECONDS);
  assert.equal(wavSeconds(wav(24000, 24000 * MAX_VOICE_SECONDS + 1)), null);
  assert.equal(wavSeconds(wav(7999, 8000)), null);
  assert.equal(wavSeconds(wav(24000, 0)), null);
  assert.equal(wavSeconds(new Uint8Array(MAX_WAV_BYTES + 1)), null);
});
test("malformed headers and declared lengths cannot underreport audio", () => {
  for (const change of [
    b => b.writeUInt32LE(1, 4), b => b.writeUInt32LE(8000, 24),
    b => b.writeUInt32LE(2, 40), b => b.writeUInt16LE(2, 22),
    b => b.writeUInt16LE(3, 20), b => b.writeUInt16LE(8, 34), b => b.write("JUNK", 36),
  ]) {
    const b = wav(24000, 24000); change(b); assert.equal(wavSeconds(b), null);
  }
});
test("usage responses fail closed on missing or malformed fields", () => {
  const ok = { status: "ok", voice_seconds: 20, voice_limit: 300, messages: 1,
    message_limit: 20, resets_on: "2027-01-01", advanced: false };
  assert.deepEqual(parseUsage(ok), ok);
  assert.equal(parseUsage({ ...ok, status: "limit" }).status, "limit");
  for (const v of [null, {}, { ...ok, messages: -1 }, { ...ok, voice_limit: "300" },
    { ...ok, status: "unavailable" }, { ...ok, resets_on: "tomorrow" }, { ...ok, advanced: 1 }])
    assert.equal(parseUsage(v), null);
});
test("migration locks reservations and blocks direct table access", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261230132713_ai_usage_enforcement.sql", import.meta.url), "utf8");
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on public\.ai_usage_monthly from public, anon, authenticated/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /u uuid := auth\.uid\(\)/);
  assert.match(sql, /usage\.voice_seconds \+ extra_seconds > voice_limit/);
  assert.match(sql, /usage\.messages \+ extra_messages > message_limit/);
  assert.match(sql, /perform public\.admin_require\('billing'\)/);
});
test("metered mode rejects the unmetered realtime endpoint", () => {
  const route = readFileSync(new URL("../../src/app/api/voice-assistant/session/route.ts", import.meta.url), "utf8");
  assert.match(route, /if \(featureOn\("ai_usage_enforcement"\) \|\| featureOn\("ai_general_availability"\)\) return failure\(403\)/);
});
