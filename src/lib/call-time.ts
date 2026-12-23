// A missing call is a TBD value. Keep it after scheduled calls in ascending lists.
export function formatTime(t: string | null | undefined): string {
  if (t == null || t === "") return "TBD";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
