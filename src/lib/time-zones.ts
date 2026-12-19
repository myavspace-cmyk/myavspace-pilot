// Venue time zones (ships disabled: venue_time_zones; switch on only after database stage 1 is applied).
// Owner decision: every event uses its venue's own zone; there is no default zone, so the planner always chooses.
export const COMMON_ZONES: { zone: string; label: string }[] = [
  { zone: "America/New_York", label: "Eastern (New York, Miami, Atlanta)" },
  { zone: "America/Chicago", label: "Central (Chicago, Dallas, Austin)" },
  { zone: "America/Denver", label: "Mountain (Denver, Salt Lake City)" },
  { zone: "America/Phoenix", label: "Arizona (no daylight saving)" },
  { zone: "America/Los_Angeles", label: "Pacific (Los Angeles, Las Vegas, Seattle)" },
  { zone: "America/Anchorage", label: "Alaska" },
  { zone: "Pacific/Honolulu", label: "Hawaii" },
  { zone: "America/Puerto_Rico", label: "Atlantic (Puerto Rico)" },
  { zone: "America/Toronto", label: "Toronto" },
  { zone: "America/Vancouver", label: "Vancouver" },
  { zone: "America/Mexico_City", label: "Mexico City" },
  { zone: "Europe/London", label: "London" },
];

// All zones the runtime knows (the database checks the name again against its own list).
export function allZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  return intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : COMMON_ZONES.map((z) => z.zone);
}

export function validZone(z: string): boolean {
  const t = z.trim();
  if (!t || t.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: t }); return true; } catch { return false; }
}
