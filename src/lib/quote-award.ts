// The UI never confirms a conflicting zone change. A missing field is a
// legacy/no-picker call, while a supplied invalid value must fail closed.
export function awardArgs(req: string, rawZone: string, supplied: boolean, validZone: (zone: string) => boolean):
  { ok: true; value: { p_req: string; p_time_zone?: string } } | { ok: false } {
  if (!supplied) return { ok: true, value: { p_req: req } };
  const zone = rawZone.trim();
  if (!zone || !validZone(zone)) return { ok: false };
  return { ok: true, value: { p_req: req, p_time_zone: zone } };
}
