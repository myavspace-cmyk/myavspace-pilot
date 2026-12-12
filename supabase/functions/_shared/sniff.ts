// Floor plan file-type check from the first bytes. Pure (no Deno or Node APIs) so it runs in the Edge Function and in unit tests.
export const PLAN_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export type PlanMime = (typeof PLAN_TYPES)[number];

export function sniffPlan(b: Uint8Array): PlanMime | null {
  const at = (i: number, s: number[]) => s.every((x, k) => b[i + k] === x);
  if (b.length >= 5 && at(0, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";        // %PDF-
  if (b.length >= 8 && at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (b.length >= 3 && at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (b.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp"; // RIFF....WEBP
  return null;
}

/** Accept only when the bytes match the declared type exactly. */
export const planBytesOk = (b: Uint8Array, declared: string) => sniffPlan(b) === declared;
