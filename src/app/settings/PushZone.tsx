import { COMMON_ZONES, allZones } from "@/lib/time-zones";

// Time zone for quiet hours. Starts at the saved zone (America/New_York until a member changes it).
export default function PushZone({ saved }: { saved: string }) {
  const common = new Set(COMMON_ZONES.map((z) => z.zone));
  const all = allZones();
  const value = all.includes(saved) || common.has(saved) ? saved : "America/New_York";
  return (
    <label className="f small" style={{ marginTop: 6 }}>Quiet hours time zone
      <select name="tz" defaultValue={value} data-testid="push-tz">
        <optgroup label="Common">{COMMON_ZONES.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}</optgroup>
        <optgroup label="All time zones">{all.filter((z) => !common.has(z)).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</optgroup>
      </select>
    </label>
  );
}
