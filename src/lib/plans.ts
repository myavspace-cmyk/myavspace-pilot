// Floor plans (feature "floor_plans", ships off). Client-side checks are for quick feedback only; the database and the
// verifier Edge Function check everything again.
export const PLAN_MIME = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const PLAN_MAX = 26214400; // 25 MB
export const SIGNED_URL_SECONDS = 120; // per view, never cached (documented residual risk: valid up to 120 s after revocation)
export const PIN_KINDS: Record<string, string> = { foh: "Front of house", video: "Video", power: "Power", dock: "Loading dock", rigging: "Rigging", stage: "Stage", note: "Note" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

export function planFileError(f: { type: string; size: number } | null, title: string): string | null {
  if (!f) return "Choose a file.";
  if (!(PLAN_MIME as readonly string[]).includes(f.type)) return "Upload a PDF, PNG, JPEG or WebP.";
  if (f.size < 1 || f.size > PLAN_MAX) return "Files can be up to 25 MB.";
  if (!title.trim() || title.trim().length > 120) return "Give the plan a name (up to 120 characters).";
  return null;
}

export function planError(m: string): string {
  if (/off/i.test(m)) return "Floor plans are switched off.";
  if (/Not allowed|production admin/i.test(m)) return "You can't change floor plans for this room.";
  if (/not verified|changed after verification/i.test(m)) return "The upload couldn't be confirmed. Upload it again.";
  if (/Too many/i.test(m)) return "Too many unfinished uploads. Try again later.";
  if (/PDF, PNG|25 MB/.test(m)) return m;
  return "Something went wrong with the floor plan. Try again.";
}
