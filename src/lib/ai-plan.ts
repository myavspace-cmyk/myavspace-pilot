// Plan catalog metadata. Usage enforcement must be added before general activation.
export type AiAllowance = { voiceMinutes: number; textMessages: number; advanced: boolean };
type Limits = Record<string, unknown> | null | undefined;
const validCount = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 9999;

export function aiAllowance(limits: Limits): AiAllowance | null {
  if (!limits) return null;
  const { ai_voice_minutes: voiceMinutes, ai_text_messages: textMessages, ai_advanced: advanced } = limits;
  if (!validCount(voiceMinutes) || !validCount(textMessages) || (advanced !== 0 && advanced !== 1)) return null;
  return { voiceMinutes, textMessages, advanced: advanced === 1 };
}

export function aiPlanFields(form: FormData): { ok: true; limits: Record<string, number> } | { ok: false } {
  const keys = ["ai_voice_minutes", "ai_text_messages", "ai_advanced"] as const;
  const raw = keys.map(k => String(form.get(k) ?? "").trim());
  if (raw.every(v => v === "")) return { ok: true, limits: {} };
  if (raw.some(v => !/^\d{1,4}$/.test(v))) return { ok: false };
  const [voice, text, advanced] = raw.map(Number);
  if (advanced !== 0 && advanced !== 1) return { ok: false };
  return { ok: true, limits: { ai_voice_minutes: voice, ai_text_messages: text, ai_advanced: advanced } };
}

// Optional offers are catalog settings only. Prices are stored in integer cents.
function cents(raw: string): number | null {
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return value >= 1 && value <= 999999 ? value : null;
}
export function aiOfferFields(form: FormData): { ok: true; limits: Record<string, number> } | { ok: false } {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const count = (raw: string, allowZero = false): number | null => {
    if (!/^\d{1,4}$/.test(raw)) return null;
    const n = Number(raw);
    return n > 0 || allowZero ? n : null;
  };
  const pack = [value("ai_pack_minutes"), value("ai_pack_price"), value("ai_pack_expiry_days")];
  const plus = [value("ai_plus_minutes"), value("ai_plus_price")];
  const limits: Record<string, number> = {};
  if (pack.some(Boolean)) {
    const minutes = count(pack[0]), price = cents(pack[1]), expiry = count(pack[2], true);
    if (minutes === null || price === null || expiry === null) return { ok: false };
    Object.assign(limits, { ai_pack_minutes: minutes, ai_pack_price_cents: price, ai_pack_expiry_days: expiry });
  }
  if (plus.some(Boolean)) {
    const minutes = count(plus[0]), price = cents(plus[1]);
    if (minutes === null || price === null) return { ok: false };
    Object.assign(limits, { ai_plus_minutes: minutes, ai_plus_price_cents: price });
  }
  return { ok: true, limits };
}

export function centsInput(value: unknown): string {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 999999 ? (value / 100).toFixed(2) : "";
}
