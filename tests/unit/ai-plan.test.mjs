import { test } from "node:test";
import assert from "node:assert/strict";
import { aiAllowance, aiOfferFields, aiPlanFields, centsInput } from "../../src/lib/ai-plan.ts";
import { readFileSync } from "node:fs";

function form(voice = "", text = "", advanced = "") {
  const f = new FormData();
  f.set("ai_voice_minutes", voice);
  f.set("ai_text_messages", text);
  f.set("ai_advanced", advanced);
  return f;
}
test("optional offers store exact cents and require complete settings", () => {
  const f = new FormData();
  assert.deepEqual(aiOfferFields(f), { ok: true, limits: {} });
  f.set("ai_pack_minutes", "60"); f.set("ai_pack_price", "9.95");
  assert.deepEqual(aiOfferFields(f), { ok: false });
  f.set("ai_pack_expiry_days", "0"); f.set("ai_plus_minutes", "120"); f.set("ai_plus_price", "19.90");
  assert.deepEqual(aiOfferFields(f), { ok: true, limits: { ai_pack_minutes: 60, ai_pack_price_cents: 995,
    ai_pack_expiry_days: 0, ai_plus_minutes: 120, ai_plus_price_cents: 1990 } });
  assert.equal(centsInput(995), "9.95");
  assert.equal(centsInput(undefined), "");
  f.set("ai_plus_price", "9.999");
  assert.deepEqual(aiOfferFields(f), { ok: false });
  f.set("ai_plus_price", "-1");
  assert.deepEqual(aiOfferFields(f), { ok: false });
});
test("AI plan fields accept free and paid allowances, including zero", () => {
  const result = aiPlanFields(form("5", "20", "0"));
  assert.deepEqual(result, { ok: true, limits: { ai_voice_minutes: 5, ai_text_messages: 20, ai_advanced: 0 } });
  assert.deepEqual(aiAllowance(result.limits), { voiceMinutes: 5, textMessages: 20, advanced: false });
  assert.deepEqual(aiAllowance({ ai_voice_minutes: 60, ai_text_messages: 200, ai_advanced: 1 }),
    { voiceMinutes: 60, textMessages: 200, advanced: true });
  assert.deepEqual(aiPlanFields(form("0", "0", "0")), { ok: true, limits: { ai_voice_minutes: 0, ai_text_messages: 0, ai_advanced: 0 } });
});
test("missing and invalid AI settings are handled without defaulting to paid access", () => {
  assert.deepEqual(aiPlanFields(form()), { ok: true, limits: {} });
  for (const f of [form("5", "", "0"), form("-1", "20", "0"), form("1.5", "20", "0"),
    form("10000", "20", "0"), form("5", "20", "2"), form("5", "20", "")]) {
    assert.deepEqual(aiPlanFields(f), { ok: false });
  }
  assert.equal(aiAllowance({ ai_voice_minutes: 60 }), null);
  assert.equal(aiAllowance({ ai_voice_minutes: "60", ai_text_messages: 200, ai_advanced: 1 }), null);
});
test("catalog migration preserves prices and unrelated limits", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261230125346_ai_plan_allowances.sql", import.meta.url), "utf8");
  assert.match(sql, /set limits = p\.limits \|\| jsonb_build_object/);
  assert.match(sql, /and not \(p\.limits \?\|/);
  for (const code of ["free_basic", "free_pro", "pl_basic", "pl_std", "co_pct", "co_flat", "lab_pct", "lab_flat"])
    assert.ok(sql.includes("'" + code + "'"));
  assert.doesNotMatch(sql, /set\s+(monthly_price|annual_price|pct)\s*=/i);
});
