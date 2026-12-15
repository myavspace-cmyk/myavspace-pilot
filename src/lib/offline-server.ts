import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSnapshot, type Viewer, type Snapshot, type RosterRow } from "@/lib/offline-snapshot";

// Server side of the offline show-day snapshot (phase 1, read-only, ships disabled). Identity and permissions come only
// from the signed-in session and permission-checked database functions (RLS); the request supplies nothing but the
// show id. Any failed read fails the whole request: a partial snapshot is never produced.
export const PLATFORM_TZ = "America/Chicago";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Loaded = { ok: true; snapshot: Snapshot } | { ok: false; status: 400 | 401 | 403 | 404 | 503; reason: string };

const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** Last millisecond of a calendar date in a time zone, as epoch ms (handles DST). */
export function endOfDay(date: string, tz = PLATFORM_TZ): number {
  const next = Date.parse(`${addDay(date, 1)}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(next)).reduce((a, p) => ({ ...a, [p.type]: p.value }), {} as Record<string, string>);
  const asLocal = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return next + (next - asLocal) - 1; // local midnight of the next day, minus 1 ms
}

type Q<T> = { data: T | null; error: unknown };
const failed = (...qs: Q<unknown>[]) => qs.some((q) => !!q.error);

export async function loadSnapshot(sb: SupabaseClient, eventId: string, serverNow = Date.now()): Promise<Loaded> {
  if (!UUID.test(eventId)) return { ok: false, status: 400, reason: "bad event id" };
  const { data: { user }, error: uErr } = await sb.auth.getUser();          // verified with the auth server
  if (uErr || !user) return { ok: false, status: 401, reason: "signed out" };

  const [ev, role, today] = await Promise.all([
    sb.from("events").select("id, name, venue, production_org, production:production_org(name)").eq("id", eventId).maybeSingle() as unknown as Promise<Q<{ id: string; name: string; venue: string; production_org: string; production: { name: string } | null }>>,
    sb.rpc("event_role", { p_event: eventId }) as unknown as Promise<Q<string>>,
    sb.rpc("pilot_today") as unknown as Promise<Q<string>>,
  ]);
  if (failed(ev, role, today)) return { ok: false, status: 503, reason: "lookup failed" };
  if (!ev.data) return { ok: false, status: 404, reason: "not found" };      // RLS: not on this show
  if (!role.data || role.data === "planner") return { ok: false, status: 403, reason: "no offline copy for this role" };
  const dates = [String(today.data), addDay(String(today.data), 1)];
  const prodOrg = ev.data.production_org;

  // Who is this person on this show? (server-side only)
  const [tech, scopes, memberships] = await Promise.all([
    role.data === "production" ? sb.rpc("is_inhouse_tech", { p_org: prodOrg }) as unknown as Promise<Q<boolean>> : Promise.resolve({ data: false, error: null }),
    sb.rpc("checkin_scopes", { p_event: eventId }) as unknown as Promise<Q<{ work_date: string; scope_org: string; is_lead: boolean }[]>>,
    sb.from("memberships").select("org_id, orgs(kind)").eq("user_id", user.id) as unknown as Promise<Q<{ org_id: string; orgs: { kind: string } | null }[]>>,
  ]);
  if (failed(tech, scopes, memberships)) return { ok: false, status: 503, reason: "lookup failed" };
  const candidateOrgs = role.data === "production" ? [prodOrg] : role.data === "labor" ? (memberships.data ?? []).filter((m) => m.orgs?.kind === "labor").map((m) => m.org_id) : [];
  const coord = await Promise.all(candidateOrgs.map((o) => sb.rpc("is_labor_coordinator", { p_org: o }) as unknown as Promise<Q<boolean>>));
  if (failed(...coord)) return { ok: false, status: 503, reason: "lookup failed" };
  const coordinatorOf = candidateOrgs.filter((_, i) => coord[i].data === true);
  const leads = (scopes.data ?? []).filter((s) => s.is_lead && dates.includes(s.work_date)).map((s) => `${s.work_date}|${s.scope_org}`);
  const kind: Viewer["kind"] = role.data === "production" && !tech.data ? "production_office" : coordinatorOf.length ? "labor_coordinator" : "crew";
  const seesGearQ = kind === "production_office" ? await (sb.rpc("sees_gear", { p_org: prodOrg }) as unknown as Promise<Q<boolean>>) : { data: false, error: null };
  if (failed(seesGearQ)) return { ok: false, status: 503, reason: "lookup failed" };
  const viewer: Viewer = { userId: user.id, kind, leads, coordinatorOf, seesGear: seesGearQ.data === true };

  // Own calls (RLS: offers.freelancer_id = auth.uid()).
  type O = { id: string; call_time: string | null; hours: number | null; location: string | null; change_pending: boolean;
    staffing_requests: { position: string; work_date: string; call_time: string; hours: number; room: string | null } | null };
  const mine = await (sb.from("offers").select("id, call_time, hours, location, change_pending, staffing_requests(position, work_date, call_time, hours, room)")
    .eq("event_id", eventId).eq("freelancer_id", user.id).eq("status", "confirmed") as unknown as Promise<Q<O[]>>);
  if (failed(mine)) return { ok: false, status: 503, reason: "lookup failed" };
  const myCalls = (mine.data ?? []).filter((o) => o.staffing_requests).map((o) => ({ offer_id: o.id, event_name: ev.data!.name, venue: ev.data!.venue,
    work_date: o.staffing_requests!.work_date, call_time: o.call_time ?? o.staffing_requests!.call_time, hours: Number(o.hours ?? o.staffing_requests!.hours),
    position: o.staffing_requests!.position, location: o.location, room: o.staffing_requests!.room, change_pending: o.change_pending, production_contact: ev.data!.production?.name ?? null }));

  let roster: RosterRow[] = []; let openPositions: { position: string; work_date: string; open: number; labor_org: string | null }[] = [];
  let gear: { section: string; qty: number; status: string }[] | null = null; let phones: { offer_id: string; phone: string | null }[] = [];
  if (kind !== "crew") {
    const [r, reqs] = await Promise.all([
      sb.rpc("event_roster", { p_event: eventId }) as unknown as Promise<Q<{ offer_id: string; position: string; work_date: string; call_time: string; crew_name: string; status: string; team_org: string | null }[]>>,
      sb.from("staffing_requests").select("id, position, work_date, headcount, status, labor_org").eq("event_id", eventId) as unknown as Promise<Q<{ id: string; position: string; work_date: string; headcount: number; status: string; labor_org: string | null }[]>>,
    ]);
    if (failed(r, reqs)) return { ok: false, status: 503, reason: "lookup failed" };
    const confirmed = (r.data ?? []).filter((x) => x.status === "confirmed" && dates.includes(x.work_date));
    // Check-in state from the sheets this person may see (their scopes; the office sees all).
    const sheets = (scopes.data ?? []).filter((s) => dates.includes(s.work_date) && (kind === "production_office" || coordinatorOf.includes(s.scope_org) || s.is_lead));
    const att = await Promise.all(sheets.map((s) => sb.rpc("attendance_sheet", { p_event: eventId, p_date: s.work_date, p_scope: s.scope_org }) as unknown as Promise<Q<{ offer_id: string; time_in: string | null; time_out: string | null }[]>>));
    if (failed(...att)) return { ok: false, status: 503, reason: "lookup failed" };
    const inOut = new Map(att.flatMap((a) => a.data ?? []).map((a) => [a.offer_id, a]));
    roster = confirmed.map((x) => ({ offer_id: x.offer_id, crew_name: x.crew_name, position: x.position, work_date: x.work_date, call_time: x.call_time, room: null,
      team_org: x.team_org, checked_in: !!inOut.get(x.offer_id)?.time_in, checked_out: !!inOut.get(x.offer_id)?.time_out }));
    // Open spots per position (confirmed bookings counted from the roster, which carries no request id: by position+date+team).
    const filled = new Map<string, number>(); for (const x of confirmed) { const k = `${x.position}|${x.work_date}|${x.team_org}`; filled.set(k, (filled.get(k) ?? 0) + 1); }
    openPositions = (reqs.data ?? []).filter((q) => dates.includes(q.work_date) && q.status !== "draft").map((q) => {
      const k = `${q.position}|${q.work_date}|${q.labor_org}`; const used = Math.min(filled.get(k) ?? 0, q.headcount); filled.set(k, (filled.get(k) ?? 0) - used);
      return { position: q.position, work_date: q.work_date, open: q.headcount - used, labor_org: q.labor_org };
    }).filter((q) => q.open > 0);
    if (viewer.seesGear) {
      const [secs, lines] = await Promise.all([
        sb.from("gear_sections").select("id, label").eq("event_id", eventId) as unknown as Promise<Q<{ id: string; label: string }[]>>,
        sb.from("gear_lines").select("section_id, qty, status").eq("event_id", eventId) as unknown as Promise<Q<{ section_id: string; qty: number; status: string }[]>>,
      ]);
      if (failed(secs, lines)) return { ok: false, status: 503, reason: "lookup failed" };
      const label = new Map((secs.data ?? []).map((x) => [x.id, x.label])); const agg = new Map<string, { section: string; qty: number; status: string }>();
      for (const l of lines.data ?? []) { const k = `${l.section_id}|${l.status}`; const cur = agg.get(k) ?? { section: label.get(l.section_id) ?? "Gear", qty: 0, status: l.status }; cur.qty += l.qty; agg.set(k, cur); }
      gear = [...agg.values()];
    }
    // Phones only when this person may hold some (coordinators and leads); filtered again to their crew in buildSnapshot.
    if (coordinatorOf.length || leads.length) {
      const c = await (sb.rpc("event_crew_contacts", { p_event: eventId }) as unknown as Promise<Q<{ offer_id: string; phone: string | null }[]>>);
      if (failed(c)) return { ok: false, status: 503, reason: "lookup failed" };
      phones = c.data ?? [];
    }
  }
  return { ok: true, snapshot: buildSnapshot({ viewer, eventId, dates, serverNow, lastShowDayEnd: endOfDay(dates[1]), myCalls, roster, openPositions, gear, phones }) };
}

/** Reconnect check: which stored copies must be wiped because this person can no longer see that show (or that day). */
export async function offlineStatus(sb: SupabaseClient, eventIds: string[]): Promise<{ status: 200 | 401 | 503; wipe: string[]; userId?: string }> {
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) return { status: 401, wipe: eventIds };                 // signed out: the device wipes everything
  const ids = eventIds.filter((x) => UUID.test(x)).slice(0, 20);
  const roles = await Promise.all(ids.map((e) => sb.rpc("event_role", { p_event: e }) as unknown as Promise<Q<string>>));
  if (failed(...roles)) return { status: 503, wipe: [] };                     // can't tell: keep until expiry, retry later
  const wipe = ids.filter((_, i) => !roles[i].data || roles[i].data === "planner");
  return { status: 200, wipe: [...wipe, ...eventIds.filter((x) => !UUID.test(x))], userId: user.id };
}
