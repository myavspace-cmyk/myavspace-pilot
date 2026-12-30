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
