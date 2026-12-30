export function assistantAccess(p: {
  userId: string;
  general: boolean;
  voice: boolean;
  metered: boolean;
  lookups: boolean;
  keyPresent: boolean;
  pilotAllowed: boolean;
}): boolean {
  if (!p.userId || !p.voice || !p.keyPresent) return false;
  if (p.general) return p.metered && p.lookups;
  return p.pilotAllowed;
}
