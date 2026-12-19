import { COMMON_ZONES, allZones } from "@/lib/time-zones";

// Required venue time-zone choice. No zone is pre-selected (owner decision: no default zone).
export default function ZonePicker({ name = "time_zone", testid = "venue-zone", label = "Venue time zone" }: { name?: string; testid?: string; label?: string }) {
  const common = new Set(COMMON_ZONES.map((z) => z.zone));
  return (
    <label className="f">{label}
      <select name={name} required defaultValue="" data-testid={testid}>
        <option value="" disabled>Choose the venue&apos;s time zone</option>
        <optgroup label="Common">{COMMON_ZONES.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}</optgroup>
        <optgroup label="All time zones">{allZones().filter((z) => !common.has(z)).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</optgroup>
      </select>
    </label>
  );
}
