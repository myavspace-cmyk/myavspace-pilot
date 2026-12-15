// Offline show-day snapshot rules (phase 1, read-only). Pure: decides what a person's offline copy may contain, when it
// expires and when a stored copy may be shown. Design: docs/plans/offline-show-day-security.md (PR #57), owner
// decisions of 2026-12-15. Nothing here fetches, stores or serves data; the endpoint and offline page come later and
// ship disabled (offline_showday). Every record is rebuilt from an allow-list, so extra fields passed in (pay, notes,
// other people's details) can never reach the snapshot.
export const SNAPSHOT_VERSION = 1;
const H = 3_600_000;
export const LIMITS = { afterShowDayMs: 12 * H, maxAgeMs: 48 * H, phonesMaxAgeMs: 24 * H } as const;

export type Viewer = {
  userId: string;
  kind: "crew" | "labor_coordinator" | "production_office";
  /** Check-in scopes this person leads (checkin_scopes.lead_user), as "date|scope_org". */
  leads: string[];
  /** Labor coordinator of these companies (is_labor_coordinator), including an in-house labor department. */
  coordinatorOf: string[];
  seesGear: boolean;
};
export type MyCall = { offer_id: string; event_name: string; venue: string; work_date: string; call_time: string; hours: number;
  position: string; location: string | null; room: string | null; change_pending: boolean; production_contact: string | null };
export type RosterRow = { offer_id: string; crew_name: string; position: string; work_date: string; call_time: string; room: string | null;
  team_org: string | null; checked_in: boolean; checked_out: boolean };
export type GearRow = { section: string; qty: number; status: string };
export type SnapshotInput = {
  viewer: Viewer; eventId: string; dates: string[];                 // today and tomorrow (platform time zone)
  serverNow: number;                                                // server clock, ms
  lastShowDayEnd: number;                                           // end of the last date in `dates`, ms, platform time zone
  myCalls: MyCall[]; roster: RosterRow[]; openPositions: { position: string; work_date: string; open: number; labor_org: string | null }[];
  gear: GearRow[] | null;
  phones: { offer_id: string; phone: string | null }[];             // from event_crew_contacts (already permission-checked)
};
export type Snapshot = {
  v: number; userId: string; eventId: string; dates: string[]; generatedAt: number; expiresAt: number; phonesExpireAt: number | null;
  myCalls: MyCall[]; roster: (Omit<RosterRow, "team_org">)[]; openPositions: { position: string; work_date: string; open: number }[];
  gear: GearRow[] | null; phones: { offer_id: string; phone: string }[];
};

const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> => Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>;
const CALL_KEYS = ["offer_id", "event_name", "venue", "work_date", "call_time", "hours", "position", "location", "room", "change_pending", "production_contact"] as const;
const ROSTER_KEYS = ["offer_id", "crew_name", "position", "work_date", "call_time", "room", "checked_in", "checked_out"] as const;

/** Rows of the roster this viewer may hold offline: production office sees the show's roster; a labor coordinator
 *  only their companies' crew; crew no roster at all. */
function rosterFor(v: Viewer, rows: RosterRow[], dates: string[]): RosterRow[] {
  const inDays = rows.filter((r) => dates.includes(r.work_date));
  if (v.kind === "production_office") return inDays;
  if (v.kind === "labor_coordinator") return inDays.filter((r) => r.team_org !== null && v.coordinatorOf.includes(r.team_org));
  return [];
}
/** Crew whose phone numbers this viewer may hold: only authorized coordinators (their companies' crew) and leads
 *  (crew in the check-in scopes they lead, on that date). Nobody else gets phones offline. */
export function phoneScope(v: Viewer, rows: RosterRow[], dates: string[]): Set<string> {
  const ids = new Set<string>();
  for (const r of rows) {
    if (!dates.includes(r.work_date) || !r.team_org) continue;
    if (v.coordinatorOf.includes(r.team_org) || v.leads.includes(`${r.work_date}|${r.team_org}`)) ids.add(r.offer_id);
  }
  return ids;
}

export function buildSnapshot(i: SnapshotInput): Snapshot {
  const v = i.viewer;
  const expiresAt = Math.min(i.lastShowDayEnd + LIMITS.afterShowDayMs, i.serverNow + LIMITS.maxAgeMs);
  const allowed = phoneScope(v, i.roster, i.dates);
  const phones = i.phones.filter((p) => allowed.has(p.offer_id) && !!p.phone?.trim()).map((p) => ({ offer_id: p.offer_id, phone: String(p.phone).trim().slice(0, 40) }));
  return {
    v: SNAPSHOT_VERSION, userId: v.userId, eventId: i.eventId, dates: [...i.dates], generatedAt: i.serverNow, expiresAt,
    phonesExpireAt: phones.length ? Math.min(expiresAt, i.serverNow + LIMITS.phonesMaxAgeMs) : null,
    myCalls: i.myCalls.filter((c) => i.dates.includes(c.work_date)).map((c) => pick(c, CALL_KEYS)),
    roster: rosterFor(v, i.roster, i.dates).map((r) => pick(r, ROSTER_KEYS)),
    // Open positions: production office sees the show's; a labor coordinator only positions routed to their companies.
    openPositions: v.kind === "crew" ? [] : i.openPositions.filter((p) => i.dates.includes(p.work_date)
      && (v.kind === "production_office" || (p.labor_org !== null && v.coordinatorOf.includes(p.labor_org)))).map((p) => pick(p, ["position", "work_date", "open"] as const)),
    gear: v.kind === "production_office" && v.seesGear && i.gear ? i.gear.map((g) => pick(g, ["section", "qty", "status"] as const)) : null,
    phones,
  };
}

/** Whether a stored snapshot may be shown now, and in what form. The device clock isn't trusted alone: elapsed time
 *  since download (monotonic, when available) also counts, and the stricter of the two wins. */
export function usableSnapshot(s: Snapshot, opts: { userId: string; deviceNow: number; downloadedAtDevice: number; elapsedMs?: number }):
  { show: false; reason: "other-user" | "expired" | "version" } | { show: true; snapshot: Snapshot; asOf: number; phonesRemoved: boolean } {
  if (s.v !== SNAPSHOT_VERSION) return { show: false, reason: "version" };
  if (s.userId !== opts.userId) return { show: false, reason: "other-user" };
  const byClock = s.generatedAt + Math.max(0, opts.deviceNow - opts.downloadedAtDevice);
  const now = Math.max(byClock, s.generatedAt + Math.max(0, opts.elapsedMs ?? 0), opts.deviceNow < opts.downloadedAtDevice ? Infinity : 0);
  if (now >= s.expiresAt) return { show: false, reason: "expired" };
  const phonesGone = s.phonesExpireAt !== null && now >= s.phonesExpireAt;
  return { show: true, snapshot: phonesGone ? { ...s, phones: [], phonesExpireAt: null } : s, asOf: s.generatedAt, phonesRemoved: phonesGone };
}
