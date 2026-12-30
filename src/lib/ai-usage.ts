export const MAX_VOICE_SECONDS = 15;
export const MAX_WAV_BYTES = 44 + 48_000 * 2 * MAX_VOICE_SECONDS;

// Accept only the canonical mono PCM16 WAV produced by our recorder.
// Duration is calculated from bytes, never from a client-supplied duration.
export function wavSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 46 || bytes.byteLength > MAX_WAV_BYTES) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number, s: string) => [...s].every((c, i) => v.getUint8(at + i) === c.charCodeAt(0));
  if (!tag(0, "RIFF") || v.getUint32(4, true) !== bytes.length - 8 || !tag(8, "WAVE")
    || !tag(12, "fmt ") || v.getUint32(16, true) !== 16 || v.getUint16(20, true) !== 1
    || v.getUint16(22, true) !== 1 || v.getUint16(34, true) !== 16 || !tag(36, "data")) return null;
  const rate = v.getUint32(24, true), size = v.getUint32(40, true);
  if (rate < 8000 || rate > 48000 || v.getUint16(32, true) !== 2
    || v.getUint32(28, true) !== rate * 2 || size !== bytes.length - 44 || size % 2 !== 0) return null;
  const seconds = Math.ceil(size / (rate * 2));
  return seconds >= 1 && seconds <= MAX_VOICE_SECONDS ? seconds : null;
}

export type Usage = { status: "ok" | "limit"; voice_seconds: number; voice_limit: number;
  messages: number; message_limit: number; resets_on: string; advanced: boolean };
export function parseUsage(value: unknown): Usage | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Usage;
  if ((v.status !== "ok" && v.status !== "limit") || typeof v.advanced !== "boolean"
    || typeof v.resets_on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.resets_on)
    || ![v.voice_seconds, v.voice_limit, v.messages, v.message_limit].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  return v;
}
